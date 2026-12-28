#!/bin/sh
set -eu

# Run a host-controlled two-phase draft test. The first instrumentation process
# creates a real draft through the shared WebView form. A separate app process
# is then started, killed with SIGKILL (without clearing app data), and allowed
# to recover its sticky overlay service before the second phase restores and
# submits the original draft.
run_instrumentation_phase() {
  TEST_CLASS="$1"
  TEST_METHOD="$2"
  PHASE="$3"
  TEST_OUTPUT="$(adb shell am instrument -w -r \
    -e class "${TEST_CLASS}#${TEST_METHOD}" \
    -e hostDraftRecoveryPhase "${PHASE}" \
    com.samtravels.driver.test/androidx.test.runner.AndroidJUnitRunner 2>&1)" || {
      printf "%s\\n" "$TEST_OUTPUT"
      exit 1
    }
  printf "%s\\n" "$TEST_OUTPUT"
  if printf "%s" "$TEST_OUTPUT" | grep -Eq "FAILURES!!!|INSTRUMENTATION_FAILED|Process crashed" ||
      ! printf "%s" "$TEST_OUTPUT" | grep -Eq "OK \\([0-9]+ tests?\\)"; then
    echo "Host-controlled draft recovery phase failed or did not report a complete passing summary."
    adb logcat -d -s DriverOverlay:V AndroidRuntime:E WindowManager:E
    exit 1
  fi
}

verify_draft_file_on_disk() {
  PREF_FILE="$1"
  EXPECTED_KEY="$2"
  EXPECTED_VALUE="$3"
  PHASE="$4"
  PREF_XML="$(adb shell run-as com.samtravels.driver cat "shared_prefs/${PREF_FILE}.xml" 2>/dev/null | tr -d '\\r' || true)"
  ENTRY="$(printf "%s\\n" "$PREF_XML" | grep -F "$EXPECTED_KEY" || true)"
  if [ -z "$ENTRY" ] || ! printf "%s" "$ENTRY" | grep -Fq "$EXPECTED_VALUE"; then
    echo "Draft preference was not durable on disk during $PHASE (file=$PREF_FILE.xml, key=$EXPECTED_KEY)."
    printf "%s\\n" "$PREF_XML"
    exit 1
  fi
  echo "Verified durable draft preference on disk during $PHASE ($PREF_FILE.xml)."
}

kill_app_process_and_wait_for_sticky_recovery() {
  adb shell am start -n com.samtravels.driver/.LifecycleRecoveryTestActivity
  APP_PID=""
  for attempt in $(seq 1 60); do
    APP_PID="$(adb shell pidof com.samtravels.driver | tr -d '\r')"
    if [ -n "$APP_PID" ] && adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
      break
    fi
    sleep 1
  done
  if [ -z "$APP_PID" ] || ! adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
    echo "The app did not establish its overlay service before the draft process-death check."
    adb shell ps -A | grep "com.samtravels.driver" || true
    adb shell dumpsys activity services com.samtravels.driver || true
    exit 1
  fi

  echo "Draft recovery: terminating app process PID(s): $APP_PID"
  adb shell run-as com.samtravels.driver kill -9 $APP_PID
  if [ -n "${DRAFT_PREF_FILE:-}" ]; then
    verify_draft_file_on_disk "$DRAFT_PREF_FILE" "$DRAFT_PREF_KEY" "$DRAFT_PREF_VALUE" "immediately after process termination"
  fi
  NEW_PID=""
  for attempt in $(seq 1 60); do
    NEW_PID="$(adb shell pidof com.samtravels.driver | tr -d '\r')"
    if [ -n "$NEW_PID" ] && [ "$NEW_PID" != "$APP_PID" ] &&
        adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
      break
    fi
    sleep 1
  done
  if [ -z "$NEW_PID" ] || [ "$NEW_PID" = "$APP_PID" ] ||
      ! adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
    echo "The overlay service did not recover in a new process after draft process death."
    adb shell ps -A | grep "com.samtravels.driver" || true
    adb shell dumpsys activity services com.samtravels.driver || true
    adb logcat -d -v time -s ActivityManager:V DriverOverlay:V AndroidRuntime:E
    exit 1
  fi
  echo "Verified draft app-process death and sticky service recovery (PID $APP_PID -> $NEW_PID)."
  if [ -n "${DRAFT_PREF_FILE:-}" ]; then
    verify_draft_file_on_disk "$DRAFT_PREF_FILE" "$DRAFT_PREF_KEY" "$DRAFT_PREF_VALUE" "after sticky service recovery"
  fi
}

DRAFT_TEST_CLASS="com.samtravels.driver.DriverOverlayDraftProcessDeathTest"
run_draft_recovery_scenario() {
  SCENARIO="$1"
  PREPARE_METHOD="$2"
  RESTORE_METHOD="$3"
  run_instrumentation_phase "$DRAFT_TEST_CLASS" "$PREPARE_METHOD" "prepare-$SCENARIO"
  if [ "$SCENARIO" = "fare" ]; then
    DRAFT_PREF_FILE="driver-fare-drafts"
    DRAFT_PREF_KEY="draft:process-death-fare-shift:process-death-fare-trip:fare"
    DRAFT_PREF_VALUE="123.45"
  else
    DRAFT_PREF_FILE="driver-cancellation-drafts"
    DRAFT_PREF_KEY="draft:process-death-cancellation-shift:"
    DRAFT_PREF_VALUE="0"
  fi
  verify_draft_file_on_disk "$DRAFT_PREF_FILE" "$DRAFT_PREF_KEY" "$DRAFT_PREF_VALUE" "after draft preparation"
  kill_app_process_and_wait_for_sticky_recovery
  unset DRAFT_PREF_FILE DRAFT_PREF_KEY DRAFT_PREF_VALUE
  run_instrumentation_phase "$DRAFT_TEST_CLASS" "$RESTORE_METHOD" "restore-$SCENARIO"
}

run_draft_recovery_scenario fare \
  prepareFareDraftForHostProcessDeath \
  restoreFareDraftAfterHostProcessDeathAndSubmitOnce
run_draft_recovery_scenario cancellation \
  prepareCancellationDraftForHostProcessDeath \
  restoreCancellationDraftAfterHostProcessDeathAndSubmitOnce

# Seed a committed passenger-trip fixture, then let AndroidJUnitRunner exit.
# Instrumentation shutdown force-stops its target package, so no service is
# kept alive by instrumentation and no instrumentation is active during kill.
adb shell am instrument -w -r \
  -e class com.samtravels.driver.DriverLifecycleReceiverTest#bootAndPackageReplacementRestoreOverlayFromCommittedActiveShift \
  -e preserveRecoveryFixture true \
  com.samtravels.driver.test/androidx.test.runner.AndroidJUnitRunner

# Start the service from a short-lived, foreground debug Activity. This is a
# genuine app-UID start with no instrumentation session attached.
adb shell am start -n com.samtravels.driver/.LifecycleRecoveryTestActivity
APP_PID=""
for attempt in $(seq 1 60); do
  APP_PID="$(adb shell pidof com.samtravels.driver | tr -d '\r')"
  if [ -n "$APP_PID" ] && adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
    break
  fi
  sleep 1
done
if [ -z "$APP_PID" ] || ! adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
  echo "Debug lifecycle Activity did not establish the active overlay service."
  adb shell ps -A | grep "com.samtravels.driver" || true
  adb shell dumpsys activity services com.samtravels.driver || true
  adb logcat -d -s DriverOverlay:V DriverLifecycle:V AndroidRuntime:E
  exit 1
fi

echo "Lifecycle test: killing app process PID(s): $APP_PID"
adb shell run-as com.samtravels.driver kill -9 "$APP_PID"
OLD_PROCESS_GONE=false
for attempt in $(seq 1 20); do
  CURRENT_PID="$(adb shell pidof com.samtravels.driver | tr -d '\r')"
  if [ "$CURRENT_PID" != "$APP_PID" ]; then
    OLD_PROCESS_GONE=true
    break
  fi
  sleep 1
done
if [ "$OLD_PROCESS_GONE" != "true" ]; then
  echo "The requested app process kill did not produce a new process identity."
  adb shell ps -A | grep "com.samtravels.driver" || true
  adb shell dumpsys activity services com.samtravels.driver || true
  exit 1
fi

RECOVERED_PID=""
for attempt in $(seq 1 60); do
  RECOVERED_PID="$(adb shell pidof com.samtravels.driver | tr -d '\r')"
  if [ -n "$RECOVERED_PID" ] && [ "$RECOVERED_PID" != "$APP_PID" ] && adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
    break
  fi
  sleep 1
done
if [ -z "$RECOVERED_PID" ] || [ "$RECOVERED_PID" = "$APP_PID" ] || ! adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
  echo "Sticky foreground service did not recover after app-process death (old PID $APP_PID, observed PID $RECOVERED_PID)."
  adb shell ps -A | grep "com.samtravels.driver" || true
  adb shell dumpsys activity services com.samtravels.driver || true
  adb logcat -d -v time -s ActivityManager:V ActivityTaskManager:V DriverOverlay:V DriverLifecycle:V AndroidRuntime:E
  exit 1
fi
echo "Verified sticky foreground-service recovery after app-process death (PID $APP_PID -> $RECOVERED_PID)."
echo "Overlay AppOp before reboot:"
adb shell cmd appops get --user 0 com.samtravels.driver SYSTEM_ALERT_WINDOW || true

# Reboot the emulator and verify the manifest BOOT_COMPLETED receiver restores
# the overlay from the same committed SQLite shift. Keep the CI emulator's
# user unlocked: BOOT_COMPLETED is a post-unlock broadcast, and a locked
# emulator user would make this a device-setup failure rather than an app test.
adb shell settings put secure lockscreen.disabled 1
adb shell wm dismiss-keyguard || true
adb reboot
adb wait-for-device
for attempt in $(seq 1 120); do
  if [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; then break; fi
  sleep 1
done
if [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" != "1" ]; then
  echo "Emulator did not complete reboot."
  exit 1
fi
# BOOT_COMPLETED is delivered after the Android user is unlocked. Do not
# mistake sys.boot_completed=1 (system boot) for user-unlocked readiness.
adb shell wm dismiss-keyguard || true
adb shell input keyevent 82 || true
USER_UNLOCKED="false"
for attempt in $(seq 1 60); do
  USER_STATE="$(adb shell dumpsys user 2>/dev/null | tr -d '\r' | grep 'Started users state:' || true)"
  if printf "%s" "$USER_STATE" | grep -q '0=RUNNING_UNLOCKED'; then
    USER_UNLOCKED="true"
    break
  fi
  sleep 1
done
if [ "$USER_UNLOCKED" != "true" ]; then
  echo "Android user 0 did not unlock after reboot; BOOT_COMPLETED delivery cannot be verified (user state: $USER_STATE)."
  adb shell dumpsys user
  exit 1
fi
echo "Android user 0 unlocked; overlay AppOp after reboot:"
adb shell cmd appops get --user 0 com.samtravels.driver SYSTEM_ALERT_WINDOW || true
echo "Waiting for BOOT_COMPLETED receiver and overlay service."
for attempt in $(seq 1 60); do
  if adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then break; fi
  sleep 1
done
BOOT_PID="$(adb shell pidof com.samtravels.driver | tr -d '\r')"
if [ -z "$BOOT_PID" ] || ! adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
  echo "BOOT_COMPLETED did not restore the overlay service after reboot."
  adb shell dumpsys package com.samtravels.driver | grep -A12 -B4 "DriverLifecycleReceiver" || true
  adb logcat -d -v time -s DriverLifecycle:V ActivityManager:V ActivityTaskManager:V AndroidRuntime:E
  exit 1
fi
echo "Verified BOOT_COMPLETED overlay recovery after reboot (PID $BOOT_PID)."

#!/bin/sh
set -eu

# Seed and validate the committed active-trip fixture through the real
# receiver path. Let instrumentation finish before testing START_STICKY:
# Android force-stops the target package when its instrumentation runner exits.
# Killing the target while instrumentation is attached invalidates this test.
adb shell am instrument -w -r -e class com.samtravels.driver.DriverLifecycleReceiverTest#bootAndPackageReplacementRestoreOverlayFromCommittedActiveShift -e preserveRecoveryFixture true com.samtravels.driver.test/androidx.test.runner.AndroidJUnitRunner

# Instrumentation teardown force-stops its target package. Start the service
# afterwards, outside instrumentation, so process death exercises Android's
# normal sticky-service lifecycle rather than instrumentation teardown.
adb shell run-as com.samtravels.driver am start-foreground-service --user 0 -n com.samtravels.driver/.DriverOverlayService

APP_PID=""
for attempt in $(seq 1 60); do
  APP_PID="$(adb shell pidof com.samtravels.driver | tr -d '\r')"
  if [ -n "$APP_PID" ] && adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
    break
  fi
  sleep 1
done

if [ -z "$APP_PID" ] || ! adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
  echo "Overlay service process was not present after receiver test."
  adb shell ps -A | grep "com.samtravels.driver" || true
  adb shell dumpsys activity services com.samtravels.driver || true
  adb logcat -d -s DriverOverlay:V DriverLifecycle:V AndroidRuntime:E
  exit 1
fi

echo "Lifecycle test: killing app process PID(s): $APP_PID"
adb shell run-as com.samtravels.driver kill -9 "$APP_PID"
# Require the old process to disappear before accepting a different PID. This
# prevents a stale pidof result from being mistaken for a service restart.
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
  cat /tmp/sam-travels-service-instrumentation.log || true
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
  cat /tmp/sam-travels-service-instrumentation.log || true
  adb logcat -d -v time -s ActivityManager:V ActivityTaskManager:V DriverOverlay:V DriverLifecycle:V AndroidRuntime:E
  exit 1
fi
echo "Verified sticky foreground-service recovery after app-process death (PID $APP_PID -> $RECOVERED_PID)."

# Reboot the emulator and verify BOOT_COMPLETED restores the overlay from the
# same committed SQLite shift without opening MainActivity.
adb reboot
adb wait-for-device
for attempt in $(seq 1 120); do
  if [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; then
    break
  fi
  sleep 1
done
if [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" != "1" ]; then
  echo "Emulator did not complete reboot."
  exit 1
fi

for attempt in $(seq 1 60); do
  if adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
    break
  fi
  sleep 1
done
BOOT_PID="$(adb shell pidof com.samtravels.driver | tr -d '\r')"
if [ -z "$BOOT_PID" ] || ! adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
  echo "BOOT_COMPLETED did not restore the overlay service after reboot."
  adb logcat -d -s DriverOverlay:V DriverLifecycle:V AndroidRuntime:E
  exit 1
fi
echo "Verified BOOT_COMPLETED overlay recovery after reboot (PID $BOOT_PID)."

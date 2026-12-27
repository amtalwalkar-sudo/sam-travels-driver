#!/bin/sh
set -eu

# Run the receiver recovery test and keep that same target process alive.
# It seeds the committed SQLite fixture, starts the service through the real
# receiver path, verifies it, then holds the process for the host-side kill.
# A second startForegroundService() request would trigger Android's foreground
# start deadline even when the service is already running.
adb shell am instrument -w -r -e class com.samtravels.driver.DriverLifecycleReceiverTest#bootAndPackageReplacementRestoreOverlayFromCommittedActiveShift -e preserveRecoveryFixture true com.samtravels.driver.test/androidx.test.runner.AndroidJUnitRunner > /tmp/sam-travels-service-instrumentation.log 2>&1 &
INSTRUMENTATION_PID=$!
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

adb shell run-as com.samtravels.driver kill -9 "$APP_PID"
RECOVERED_PID=""
for attempt in $(seq 1 60); do
  RECOVERED_PID="$(adb shell pidof com.samtravels.driver | tr -d '\r')"
  if [ -n "$RECOVERED_PID" ] && [ "$RECOVERED_PID" != "$APP_PID" ] && adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
    break
  fi
  sleep 1
done

if [ -z "$RECOVERED_PID" ] || [ "$RECOVERED_PID" = "$APP_PID" ] || ! adb shell dumpsys activity services com.samtravels.driver | grep -q "DriverOverlayService"; then
  echo "Sticky foreground service did not recover after app-process death."
  adb logcat -d -s DriverOverlay:V DriverLifecycle:V AndroidRuntime:E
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

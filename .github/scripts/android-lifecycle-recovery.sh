#!/bin/sh
set -eu

# The receiver test has already proved both lifecycle broadcasts against the committed
# SQLite fixture. Its instrumentation runner may exit with the target process, so
# explicitly start the foreground service from that same persisted fixture before
# testing START_STICKY. This establishes a live service instance deterministically.
adb shell am start-foreground-service -n com.samtravels.driver/.DriverOverlayService
APP_PID=""
# Allow Android to start the foreground service and publish its process.
for attempt in $(seq 1 30); do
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

adb shell kill -9 "$APP_PID"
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

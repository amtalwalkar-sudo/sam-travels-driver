#!/usr/bin/env bash
set -euo pipefail

: "${ANDROID_VARIANT:?ANDROID_VARIANT is required}"
: "${ANDROID_APP_ID:?ANDROID_APP_ID is required}"
: "${ANDROID_TEST_RUNNER:?ANDROID_TEST_RUNNER is required}"
: "${ANDROID_APK_DIR:?ANDROID_APK_DIR is required}"

variant_lower="$(printf '%s' "$ANDROID_VARIANT" | tr '[:upper:]' '[:lower:]')"
app_apk="android/app/build/outputs/apk/$ANDROID_APK_DIR/app-$ANDROID_APK_DIR.apk"
test_apk="android/app/build/outputs/apk/androidTest/$ANDROID_APK_DIR/app-$ANDROID_APK_DIR-androidTest.apk"

adb shell settings put global package_verifier_enable 0
adb shell settings put global verifier_verify_adb_installs 0
(
  cd android
  ./gradlew --no-daemon -PandroidTestBuildType="$variant_lower" \
    ":app:test${ANDROID_VARIANT}UnitTest" \
    ":app:assemble${ANDROID_VARIANT}" \
    ":app:assemble${ANDROID_VARIANT}AndroidTest"
)

# Keep validation in one process: the emulator action executes each newline
# in its script as a separate shell, so variables cannot be declared there.
test -s "$app_apk" || { echo "Missing application APK: $app_apk" >&2; exit 1; }
test -s "$test_apk" || { echo "Missing instrumentation APK: $test_apk" >&2; exit 1; }
adb install -r "$app_apk"
adb install -r -t "$test_apk"
adb shell cmd appops set --user 0 "$ANDROID_APP_ID" SYSTEM_ALERT_WINDOW allow
adb shell cmd appops get --user 0 "$ANDROID_APP_ID" SYSTEM_ALERT_WINDOW
adb shell cmd appops write-settings

TEST_OUTPUT="$(adb shell am instrument -w -r "$ANDROID_TEST_RUNNER/androidx.test.runner.AndroidJUnitRunner" 2>&1)" || {
  printf '%s\n' "$TEST_OUTPUT"
  exit 1
}
printf '%s\n' "$TEST_OUTPUT"
if printf '%s' "$TEST_OUTPUT" | grep -Eq 'FAILURES!!!|INSTRUMENTATION_FAILED|Process crashed' ||
   ! printf '%s' "$TEST_OUTPUT" | grep -Eq 'OK \([0-9]+ tests?\)'; then
  echo "Android instrumentation tests failed or did not report a complete passing summary." >&2
  adb logcat -d -s DriverOverlay:V AndroidRuntime:E WindowManager:E
  exit 1
fi

ANDROID_APP_ID="$ANDROID_APP_ID" ANDROID_TEST_RUNNER="$ANDROID_TEST_RUNNER" \
  bash .github/scripts/android-lifecycle-recovery.sh

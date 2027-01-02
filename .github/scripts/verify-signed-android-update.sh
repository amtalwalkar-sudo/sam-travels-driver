#!/usr/bin/env bash
set -euo pipefail

PREVIOUS_APK="$RUNNER_TEMP/sam-travels-1.0.1888.apk"
CURRENT_APK="$RUNNER_TEMP/sam-travels-current.apk"
TEST_APK="$RUNNER_TEMP/sam-travels-update-tests.apk"
AAPT="$ANDROID_HOME/build-tools/35.0.0/aapt"

test -s "$PREVIOUS_APK"
test -s "$CURRENT_APK"
test -s "$TEST_APK"

PREVIOUS_VERSION_CODE="$("$AAPT" dump badging "$PREVIOUS_APK" | sed -n "1s/.*versionCode='\\([0-9][0-9]*\\)'.*/\\1/p")"
CURRENT_VERSION_CODE="$("$AAPT" dump badging "$CURRENT_APK" | sed -n "1s/.*versionCode='\\([0-9][0-9]*\\)'.*/\\1/p")"
CURRENT_VERSION_NAME="$("$AAPT" dump badging "$CURRENT_APK" | sed -n "1s/.*versionName='\\([^']*\\)'.*/\\1/p")"
test "$PREVIOUS_VERSION_CODE" -eq 1888
test "$CURRENT_VERSION_NAME" = "1.0.$GITHUB_RUN_NUMBER"
test "$CURRENT_VERSION_CODE" -gt "$PREVIOUS_VERSION_CODE"

adb install "$PREVIOUS_APK"
adb install -r -t "$TEST_APK"

SEED_OUTPUT="$(adb shell am instrument -w -r -e signedUpdatePhase seed -e class com.samtravels.driver.DriverStateDatabaseHistoricalMigrationTest#seedVersion12OperationalDatabaseAndDraftsForSignedInPlaceUpdate com.samtravels.driver.test/androidx.test.runner.AndroidJUnitRunner 2>&1)"
printf '%s\n' "$SEED_OUTPUT"
printf '%s' "$SEED_OUTPUT" | grep -Eq "OK \\(1 tests?\\)"

adb install -r "$CURRENT_APK"

VERIFY_OUTPUT="$(adb shell am instrument -w -r -e signedUpdatePhase verify -e class com.samtravels.driver.DriverStateDatabaseHistoricalMigrationTest#verifyVersion15DatabaseActiveWorkflowAndDraftsAfterSignedInPlaceUpdate com.samtravels.driver.test/androidx.test.runner.AndroidJUnitRunner 2>&1)"
printf '%s\n' "$VERIFY_OUTPUT"
printf '%s' "$VERIFY_OUTPUT" | grep -Eq "OK \\(1 tests?\\)"

INSTALLED_VERSION_CODE="$(adb shell dumpsys package com.samtravels.driver | grep -m1 -o 'versionCode=[0-9]*' | cut -d= -f2 | tr -d '\r')"
INSTALLED_VERSION_NAME="$(adb shell dumpsys package com.samtravels.driver | grep -m1 -o 'versionName=[^ ]*' | cut -d= -f2 | tr -d '\r')"
test "$INSTALLED_VERSION_CODE" -eq "$CURRENT_VERSION_CODE"
test "$INSTALLED_VERSION_NAME" = "$CURRENT_VERSION_NAME"

echo "Signed in-place update from v$PREVIOUS_VERSION_CODE to v$CURRENT_VERSION_CODE ($CURRENT_VERSION_NAME) preserved the populated operational database, migrated schema v12 to v15, and retained fare/cancellation drafts."

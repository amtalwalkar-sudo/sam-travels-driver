# Android native project bootstrap

This file is the one-time trigger for the GitHub-hosted Android project generator.

When this file first lands on `main`, GitHub Actions will:

1. Install the exact dependencies from the committed lockfile.
2. Build the PWA so Capacitor has the current web assets.
3. Generate the native Android project using the repository's pinned Capacitor Android version.
4. Synchronize the web assets into the Android project.
5. Push the generated native project to `platform/android-native-shell` for review in a separate pull request.

The generated project is not considered the completed Android application. The native SQLite coordinator, overlay service, permissions, lifecycle behavior, launcher assets, and shared-state proof are subsequent implementation and verification work.

## Android signing and versioning

The Android application ID is permanently `com.samtravels.driver`. Installable releases must use one long-lived release keystore so Android accepts each new APK as an update to the previous release.

The debug APK produced by `.github/workflows/android-ci.yml` is for CI/development only. Its debug signing identity is not a supported update channel and must not be distributed as the driver's installed app.

The manually triggered `.github/workflows/signed-android-release.yml` workflow builds the installable release APK. It expects these GitHub Actions repository secrets:

- `ANDROID_KEYSTORE_BASE64`: base64-encoded contents of the release JKS keystore.
- `ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ANDROID_KEY_ALIAS`: key alias inside the keystore.
- `ANDROID_KEY_PASSWORD`: private-key password.

Generate the keystore once on a trusted device and keep a secure offline copy. Never commit the keystore or passwords to this public repository. Losing the keystore prevents future APKs from updating installations signed with it.

Example key generation (run once in a trusted terminal with Java `keytool`):

```sh
keytool -genkeypair -v -keystore sam-travels-release.jks -alias sam-travels-release -keyalg RSA -keysize 4096 -validity 10000
```

Encode the keystore for the `ANDROID_KEYSTORE_BASE64` secret:

```sh
base64 sam-travels-release.jks | tr -d '\\n'
```

Add all four values under GitHub repository **Settings → Secrets and variables → Actions**. Do not paste secret values into issues, pull requests, source files, or chat.

The release workflow uses its monotonically increasing GitHub Actions run number as Android `versionCode` and sets `versionName` to `1.0.<run number>`. Every release build therefore receives a higher version code. Do not reset the workflow's run history or manually reuse an earlier version code.

After the secrets are configured, run **Actions → Signed Android Release → Run workflow**. Distribute only the resulting signed release APK, not the debug APK artifact.

Before replacing an existing installation, verify the APK's signing certificate and package identity. A one-time uninstall may be necessary when the old app was installed from a differently signed debug build; uninstalling removes its private local data. Once the permanent release is installed, keep the same keystore for every subsequent release.

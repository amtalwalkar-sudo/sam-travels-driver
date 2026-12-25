# Android native project bootstrap

This file is the one-time trigger for the GitHub-hosted Android project generator.

When this file first lands on `main`, GitHub Actions will:

1. Install the exact dependencies from the committed lockfile.
2. build the PWA so Capacitor has the current web assets.
3. Generate the native Android project using the repository's pinned Capacitor Android version.
4. Synchronize the web assets into the Android project.
5. Push the generated native project to `platform/android-native-shell` for review in a separate pull request.

The generated project is not considered the completed Android application. The native SQLite coordinator, overlay service, permissions, lifecycle behavior, launcher assets, and shared-state proof are subsequent implementation and verification work. No driver workflow is declared complete by project generation alone.

The generator intentionally does not create or commit APK signing credentials. Release signing must be configured through protected GitHub Actions secrets when release builds are introduced.

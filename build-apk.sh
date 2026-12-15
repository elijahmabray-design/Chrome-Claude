#!/usr/bin/env bash
# Builds the Chess Coach APK: bundles the web app into the Android assets, then runs Gradle.
# Needs Node 18+, JDK 17+, and the Android SDK (ANDROID_HOME or android/local.properties).
set -euo pipefail
cd "$(dirname "$0")"
(cd web && npm ci --no-audit --no-fund && npm run build)
(cd android && ./gradlew --no-daemon assembleRelease)
mkdir -p dist
cp android/app/build/outputs/apk/release/app-release.apk dist/ChessCoach.apk
echo "APK: dist/ChessCoach.apk"

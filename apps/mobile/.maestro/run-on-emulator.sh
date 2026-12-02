#!/usr/bin/env bash
# Installs the E2E APK on the running emulator and runs every Maestro flow in this folder.
# Called by .github/workflows/e2e.yml inside the emulator; never run on a developer machine.
#   run-on-emulator.sh <apk> <output dir>
set -euo pipefail

apk="$1"
out="$2"
flows="$(dirname "$0")"
mkdir -p "$out"

adb install -r "$apk"

status=0
maestro test "$flows" \
  --format junit --output "$out/report.xml" \
  --debug-output "$out/debug" || status=$?

adb logcat -d > "$out/logcat.txt" || true
# Screenshots and logs of each flow, including the screen at a failure.
cp -r "$HOME/.maestro/tests" "$out/tests" 2>/dev/null || true
exit "$status"

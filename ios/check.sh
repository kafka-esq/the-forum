#!/bin/sh
# Use a disposable simulator with no existing Forum installation.
set -eu
udid=${1:?Choose a fresh iPhone simulator by UDID}
build=${2:?Choose a separate derived data folder}
if xcrun simctl get_app_container "$udid" org.theforum.localbeta data >/dev/null 2>&1; then
  echo "Choose an unused disposable simulator. This one already has The Forum." >&2
  exit 1
fi
mkdir -p "$build"
log="$build/build.log"
# Keep test attachments in the temporary runner and never upload the app,
# private profile, screen recordings, UI hierarchy or raw test output.
if ! xcodebuild -project ios/Forum.xcodeproj -scheme Forum -configuration Debug \
  -destination "platform=iOS Simulator,id=$udid" -destination-timeout 120 \
  -derivedDataPath "$build" -parallel-testing-enabled NO \
  -maximum-concurrent-test-simulator-destinations 1 test >"$log" 2>&1; then
  grep -Ei 'error:|warning:|Testing failed|not found|timed out|failed [(]|failed to|failed with|no such|could not|fatal error|^Test Case' "$log" | tail -36 | cut -c1-360 || true
  exit 1
fi
app="$build/Build/Products/Debug-iphonesimulator/Forum.app"
cmp Common-Room-Client.html "$app/Common-Room-Client.html"
cmp ios/App/Phone.js "$app/Phone.js"
grep -E '^Test Case .* passed|Executed [0-9]+ tests?,' "$log" | tail -10
echo 'PASS iPhone tests and bundled client verification'

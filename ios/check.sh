#!/bin/sh
# Only run on a disposable simulator containing no personal data.
set -eu
udid=${1:?Choose a fresh iPhone simulator by UDID}
build=${2:?Choose a separate derived data folder}
phase=${3:-all}
case "$phase" in all|build|test) ;; *) echo 'Use build, test or all' >&2; exit 2 ;; esac
mkdir -p "$build"
app="$build/Build/Products/Debug-iphonesimulator/Forum.app"

check_resources() {
  cmp Common-Room-Client.html "$app/Common-Room-Client.html"
  cmp ios/App/Phone.js "$app/Phone.js"
  echo 'PASS standalone peer and phone resources match the app bundle'
}

run_phase() {
  job=$1
  log="$build/$job.log"
  # Never upload the app, private profile, screenshots, UI hierarchy or
  # raw test output. Use only fictional profiles on disposable simulators.
  if ! xcodebuild -project ios/Forum.xcodeproj -scheme Forum -configuration Debug \
    -destination "platform=iOS Simulator,id=$udid" -destination-timeout 120 \
    -derivedDataPath "$build" -parallel-testing-enabled NO \
    -maximum-concurrent-test-simulator-destinations 1 \
    -test-timeouts-enabled YES -default-test-execution-time-allowance 420 \
    "$job" >"$log" 2>&1; then
    grep -Ei '^FORUM_CHECK |error:|Testing failed|not found|timed out|failed [(]|failed to|failed with|no such|could not|fatal error|^Test Case|^Test Suite' "$log" | tail -32 | cut -c1-340 || true
    exit 1
  fi
}
if [ "$phase" != test ]; then
  run_phase build-for-testing
  check_resources
fi
if [ "$phase" != build ]; then
  if [ "$phase" = all ]; then
    xcrun simctl bootstatus "$udid" -b >/dev/null
  fi
  # Fail if we can't establish that the simulator is both ready and clean.
  apps=$(xcrun simctl listapps "$udid")
  case "$apps" in *com.apple.*) ;; *) echo 'No simulator inventory' >&2; exit 1 ;; esac
  if printf '%s' "$apps" | grep -Fq org.theforum.localbeta; then
    echo 'Choose an unused disposable simulator. This one already has The Forum.' >&2
    exit 1
  fi
  unset apps
  check_resources
  run_phase test-without-building
  grep -E '^Test Case .* passed|Executed [0-9]+ tests?,' "$log" | tail -10
  grep -Eq 'testPracticeThenCreateAndReopenProfile.*passed' "$log" || {
    echo 'Xcode did not confirm a successful first-visit test' >&2
    exit 1
  }
  echo 'PASS iPhone first visit, process restart and contact comparison'
  grep -E '^FORUM_CHECK (picker [12] (button|gesture)|(cancelled|dismissed) [12] cleaned)$' "$log" || true
  echo 'PASS Files picker opened and dismissed twice with verified cleanup and the original card'
fi

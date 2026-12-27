#!/bin/sh
# For a disposable macOS runner. Standard output contains only the chosen UDID.
set -eu
exec python3 - <<'PY'
import json, re, subprocess, sys

def xcrun(*args, boot=False):
    try:
        result = subprocess.run(["xcrun", *args], check=True, text=True,
                                stdout=sys.stderr if boot else subprocess.PIPE,
                                timeout=180 if boot else 60)
        return result.stdout
    except (OSError, subprocess.SubprocessError) as exc:
        sys.exit(f"iOS Simulator command failed: {exc}")

def version(value):
    return tuple(map(int, value.split(".")[:2]))

sdk = version(xcrun("--sdk", "iphonesimulator", "--show-sdk-version").strip())
inventory = json.loads(xcrun("simctl", "list", "-j"))
choices = []
for runtime in inventory["runtimes"]:
    if not runtime.get("isAvailable") or runtime.get("isBeta"):
        continue
    if not re.fullmatch(r"iOS [0-9]+(?:\.[0-9]+)*", runtime["name"]):
        continue
    os = version(runtime["version"])
    if os > sdk:
        continue
    for device in inventory["devices"].get(runtime["identifier"], []):
        name = device["name"]
        if not device.get("isAvailable") or not re.fullmatch(r"iPhone (16|17)(e| Plus| Pro( Max)?)?", name):
            continue
        # Prefer the base model on the newest available compatible runtime.
        choices.append((os, name in ("iPhone 16", "iPhone 17"), name, device["udid"]))
if not choices:
    sys.exit("No available iPhone 16 or 17 on a supported stable iOS runtime.")
os, _, name, udid = max(choices)
print(f"{name} on iOS {'.'.join(map(str, os))}", file=sys.stderr)
# -b starts a shut-down simulator. Wait for readiness even if boot has started.
xcrun("simctl", "bootstatus", udid, "-b", boot=True)
print(udid)
PY

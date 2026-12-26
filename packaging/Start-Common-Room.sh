#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -f peer.mjs ] && [ -f ../peer.mjs ]; then cd ..; fi
if ! command -v node >/dev/null 2>&1; then
  echo "Common Room needs Node.js 24 or newer. Install it from https://nodejs.org/ and reopen this file." >&2
  exit 1
fi
exec node ./peer.mjs app "$@"

#!/bin/sh
set -eu
if ! command -v node >/dev/null 2>&1; then
  echo "Helping two people needs Node.js 24 or newer. Install it from https://nodejs.org/ and reopen this file." >&2
  exit 1
fi
unset CDPATH
cd "$(dirname "$0")"
if [ ! -f research/help-window.mjs ] && [ "${PWD##*/}" = packaging ]; then cd ..; fi
if [ ! -f research/help-window.mjs ]; then
  echo "Extract the whole portable folder before opening Help-Two-People." >&2
  exit 1
fi
exec node ./research/help-window.mjs

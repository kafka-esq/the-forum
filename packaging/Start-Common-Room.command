#!/bin/sh
# Finder may start with a smaller PATH than an interactive Terminal session.
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
export PATH
exec /bin/sh "$(dirname "$0")/Start-Common-Room.sh" "$@"

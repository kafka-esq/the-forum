#!/bin/sh
# Run from the repository root. NODE can point to an extracted official binary.
set -eu
node_bin=${NODE:-node}
target=$("$node_bin" -p 'process.platform+"-"+process.arch+"-"+process.version')
if [ "$target" != linux-x64-v26.15.1 ]; then
  echo 'Packaging requires the official Node v26.15.1 Linux x64 distribution.' >&2
  exit 1
fi
license=$("$node_bin" -p 'require("node:path").resolve(process.execPath, "../../LICENSE")')
test -s "$license" || { echo "Missing Node distribution license at $license" >&2; exit 1; }

name=Common-Room-0.4.0-linux-x64
mkdir -p dist
tmp=$(mktemp -d "$PWD/dist/build.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
out="$tmp/$name"
mkdir "$out" "$tmp/check"

"$node_bin" build.mjs
unset COMMON_ROOM_TEST_EXECUTABLE
"$node_bin" --test
"$node_bin" --build-sea packaging/sea.json
chmod 755 dist/common-room
cp dist/common-room Common-Room.html Memory-Lab.html packaging/START-HERE.txt CLI.md PROTOCOL.md GOVERNANCE.md CONSTITUTION.md docs/Common-Room-Overview.pdf docs/Founding-Constitution.pdf "$out/"
cp bench/README.md "$out/Propagation.md"
cp bench/memory.svg "$out/"
sed 's|(README.md)|(Propagation.md)|g' bench/Memory.md > "$out/Memory.md"
mkdir "$out/results"
cp bench/results/memory-*.json "$out/results/"
cp bench/propagation.svg "$out/"
cp node_modules/tweetnacl/LICENSE "$out/TWEETNACL-LICENSE.txt"
cp "$license" "$out/NODE-LICENSE.txt"
(cd "$out" && sha256sum common-room Common-Room.html Memory-Lab.html Memory.md memory.svg results/memory-*.json START-HERE.txt CLI.md PROTOCOL.md GOVERNANCE.md CONSTITUTION.md Common-Room-Overview.pdf Founding-Constitution.pdf Propagation.md propagation.svg NODE-LICENSE.txt TWEETNACL-LICENSE.txt > SHA256SUMS)
XZ_OPT="-T2 -3" tar --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 -cJf "$tmp/$name.tar.xz" -C "$tmp" "$name"

tar -xJf "$tmp/$name.tar.xz" -C "$tmp/check"
check="$tmp/check/$name"
(cd "$check" && sha256sum -c SHA256SUMS && ./common-room --version)
"$node_bin" packaging/check-executable.mjs "$check/common-room"
COMMON_ROOM_TEST_EXECUTABLE="$check/common-room" "$node_bin" --test test/runtime.test.mjs test/private-runtime.test.mjs test/mesh-runtime.test.mjs

mv "$tmp/$name.tar.xz" dist/
(cd dist && sha256sum "$name.tar.xz" > "$name.tar.xz.sha256" && cat "$name.tar.xz.sha256")

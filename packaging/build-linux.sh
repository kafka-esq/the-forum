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
"$node_bin" --input-type=commonjs <<'NODE'
const {deepStrictEqual, strictEqual} = require('node:assert');
const pins = {tweetnacl:'1.0.3', 'qrcode-generator':'2.0.4', jsqr:'1.4.0'};
deepStrictEqual(require('./package.json').dependencies, pins, 'Review release dependencies and notices.');
for (const [name, version] of Object.entries(pins)) {
  const dep = require(`./node_modules/${name}/package.json`);
  strictEqual(dep.name, name);
  strictEqual(dep.version, version, `Expected ${name}@${version}. Run npm ci --ignore-scripts.`);
}
NODE

name=The-Forum-2.22.4-linux-x64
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
cp dist/common-room Common-Room-Client.html Common-Room.html Memory-Lab.html Governance-Lab.html packaging/START-HERE.txt CLI.md CONSTITUTION.md docs/Common-Room-Overview.pdf docs/Founding-Constitution.pdf "$out/"
sed 's|(bench/Governance.md)|(Governance-Trial.md)|g; s|(bench/Deputies.md)|(https://github.com/kafka-esq/the-forum/blob/main/bench/Deputies.md)|g' GOVERNANCE.md > "$out/GOVERNANCE.md"
sed 's|(src/post-request.mjs)|(https://github.com/kafka-esq/the-forum/blob/main/src/post-request.mjs)|g; s|(src/invitations.mjs)|(https://github.com/kafka-esq/the-forum/blob/main/src/invitations.mjs)|g; s|(src/governance.mjs)|(https://github.com/kafka-esq/the-forum/blob/main/src/governance.mjs)|g; s|(src/memory.mjs)|(https://github.com/kafka-esq/the-forum/blob/main/src/memory.mjs)|g' PROTOCOL.md > "$out/PROTOCOL.md"
mkdir "$out/docs"
cp docs/*.md docs/device-check.html "$out/docs/"
mkdir "$out/docs/images"
cp docs/images/*.png docs/images/*.svg "$out/docs/images/"
sed -i 's|(../bench/|(https://github.com/kafka-esq/the-forum/blob/main/bench/|g; s|(../interop/|(https://github.com/kafka-esq/the-forum/blob/main/interop/|g' "$out/docs/beta-checklist.md"
# These two guides reference the full checkout, including non-shipped tests.
sed -i 's|(../|(https://github.com/kafka-esq/the-forum/blob/main/|g' "$out/docs/components.md" "$out/docs/privacy.md" "$out/docs/adoption.md"
sed -i 's|(../packaging/RIGHTS.txt)|(../RIGHTS.txt)|g' "$out/docs/rights.md"
# Keep the licence inventory usable offline. Link unbundled tests and guides
# to the matching source snapshot, including after the next release.
source_url="https://github.com/kafka-esq/the-forum/blob/source/${name#The-Forum-}"
source_url=${source_url%-linux-x64}
sed -i 's|(\.\./packaging/protocol-kit\.json)|(../PROTOCOL-FILES.json)|g' "$out/docs/rights.md" "$out/docs/precedents.md"
sed -i -E "s@\\(\\.\\./(README\\.md|CONTRIBUTING\\.md|browser-tests/|test/|interop/)@($source_url/\\1@g" "$out/docs/rights.md" "$out/docs/review.md"
# Source and the optional web service are in a separate portable archive.
sed -i 's|(../board/|(https://github.com/kafka-esq/the-forum/blob/main/board/|g; s|(../src/|(https://github.com/kafka-esq/the-forum/blob/main/src/|g' "$out"/docs/*.md
sed 's|(bench/Live.md)|(Live.md)|g' BETA.md > "$out/BETA.md"
sed -i 's|(board/|(https://github.com/kafka-esq/the-forum/blob/main/board/|g; s|(interop/|(https://github.com/kafka-esq/the-forum/blob/main/interop/|g' "$out/CLI.md" "$out/BETA.md" "$out/PROTOCOL.md"
cp bench/Live.md "$out/Live.md"
sed -i 's|../bench/results/|../results/|g' "$out/docs/recall.md"
cp bench/README.md "$out/Propagation.md"
cp bench/memory.svg "$out/"
sed 's|(README.md)|(Propagation.md)|g' bench/Memory.md > "$out/Memory.md"
mkdir "$out/results"
cp bench/results/recall-*.json bench/results/memory-*.json bench/results/system-*.json bench/results/governance-*.json bench/results/mesh-v05-*.json "$out/results/"
sed 's|(README.md)|(Propagation.md)|g; s|(Governance.md)|(Governance-Trial.md)|g' bench/System.md > "$out/System-Trial.md"
sed 's|(System.md)|(System-Trial.md)|g; s|(../GOVERNANCE.md)|(GOVERNANCE.md)|g; s|(../Governance-Lab.html)|(Governance-Lab.html)|g' bench/Governance.md > "$out/Governance-Trial.md"
cp bench/propagation.svg "$out/"
cp node_modules/tweetnacl/LICENSE "$out/TWEETNACL-LICENSE.txt"
cp "$license" "$out/NODE-LICENSE.txt"
cp packaging/RIGHTS.txt "$out/RIGHTS.txt"
cp packaging/protocol-kit.json "$out/PROTOCOL-FILES.json"
cp LICENSE "$out/"
mkdir "$out/LICENSES"
cp LICENSES/Apache-2.0.txt LICENSES/AGPL-3.0-only.txt "$out/LICENSES/"
python3 -B packaging/build-portable.py --source-only "$out/source"
(cd "$out" && sha256sum common-room docs/*.md docs/device-check.html docs/images/* BETA.md Live.md Common-Room-Client.html Common-Room.html Memory-Lab.html Governance-Lab.html Memory.md memory.svg System-Trial.md Governance-Trial.md results/*.json START-HERE.txt CLI.md PROTOCOL.md GOVERNANCE.md CONSTITUTION.md Common-Room-Overview.pdf Founding-Constitution.pdf Propagation.md propagation.svg NODE-LICENSE.txt TWEETNACL-LICENSE.txt RIGHTS.txt PROTOCOL-FILES.json LICENSE LICENSES/*.txt source/*.zip > SHA256SUMS)
XZ_OPT="-T2 -3" tar --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 -cJf "$tmp/$name.tar.xz" -C "$tmp" "$name"

tar -xJf "$tmp/$name.tar.xz" -C "$tmp/check"
check="$tmp/check/$name"
(cd "$check" && sha256sum -c SHA256SUMS && ./common-room --version)
"$node_bin" packaging/check-notices.mjs linux "$check"
"$node_bin" packaging/check-executable.mjs "$check/common-room"
COMMON_ROOM_TEST_EXECUTABLE="$check/common-room" "$node_bin" --test test/runtime.test.mjs test/private-runtime.test.mjs test/mesh-runtime.test.mjs test/setup.test.mjs test/invitations.test.mjs test/backup.test.mjs test/launch.test.mjs test/link-runtime.test.mjs

mv "$tmp/$name.tar.xz" dist/
(cd dist && sha256sum "$name.tar.xz" > "$name.tar.xz.sha256" && cat "$name.tar.xz.sha256")

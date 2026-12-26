"""Build from a Git checkout after npm ci --ignore-scripts and node build.mjs."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
# Never copy an entire working directory, profile or dependency tree.
TOP = set("""
.gitattributes .gitignore CLI.md CONSTITUTION.md GOVERNANCE.md PROTOCOL.md README.md
Common-Room.html Governance-Lab.html Memory-Lab.html index.html app.webmanifest
apple-touch-icon.png icon-192.png icon-512.png build.mjs peer.mjs sw.js
package-lock.json package.json
""".split())
PACKAGING = {"packaging/" + name for name in
             "START-HERE.txt build-linux.sh build-portable.py build-web.mjs check-executable.mjs entry.mjs sea.json".split()}
DEPENDENCY = {"node_modules/tweetnacl/" + name for name in ("package.json", "nacl-fast.js", "LICENSE")}
SOURCE = re.compile(
    r"(?:src/[a-z-]+\.(?:mjs|js|css|html)|test/[a-z-]+\.test\.mjs|browser-tests/[a-z-]+\.py"
    r"|docs/[A-Za-z-]+\.(?:md|svg|pdf)|bench/[A-Za-z-]+\.(?:md|mjs|svg)"
    r"|bench/results/(?:governance|memory|mesh|recall|run|serial|slow|system)(?:-v[0-9]+)?-[0-9]+\.json)"
)


def read(name):
    file = ROOT / name
    if file.resolve() != file or not file.is_file():
        raise SystemExit(f"Missing or linked release file: {name}")
    return file.read_bytes()


def portable():
    manifest = json.loads(read("package.json"))
    version = manifest["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise SystemExit("Expected a numeric release version.")
    dep = json.loads(read("node_modules/tweetnacl/package.json"))
    if dep["name"] != "tweetnacl" or manifest["dependencies"] != {"tweetnacl": dep["version"]}:
        raise SystemExit("Update the portable dependency list or run npm ci --ignore-scripts.")
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
    names = TOP | PACKAGING | DEPENDENCY | {n for n in tracked if SOURCE.fullmatch(n)}
    if (ROOT / "BETA.md").exists():
        names.add("BETA.md")
    missing = set(json.loads(read("packaging/sea.json"))["assets"].values()) - names
    if missing:
        raise SystemExit(f"Missing tracked runtime files: {sorted(missing)}")
    files = {name: read(name) for name in names}
    guide = "BETA.md" if "BETA.md" in files else "CLI.md"
    files["START-HERE.txt"] = f"""COMMON ROOM  /  {version}                                     Portable

Use Node.js 24 or later, or Node.js 22.13+ in the 22.x series.
The runtime dependency is included. No package download is needed.

Extract the whole folder. From a terminal in the extracted folder run

    node peer.mjs setup

Open the full private link on this computer. Keep the terminal running.
Every member needs their own device on a trusted LAN or private VPN.
Exchange signed address cards privately and confirm the invitation and
keys with the other members through a separate channel. See {guide}.

Return to the group with    node peer.mjs start
Work away from the group    node peer.mjs start --offline
Try three local peers       node peer.mjs demo
Stop the peer with Ctrl+C. See CLI.md for details and docs/backup.md
before moving devices. Never share terminal links, keys or data folders.

Use sample messages for testing. All members can read group posts.
Private message bodies are end-to-end encrypted. This software has
not had an independent security audit.

Open Common-Room.html for a separate browser simulation.
SHA256SUMS lists the SHA-256 digest of each extracted file.
https://github.com/kafka-esq/common-room
""".encode()
    files["SHA256SUMS"] = "".join(
        f"{hashlib.sha256(files[name]).hexdigest()}  {name}\n" for name in sorted(files)
    ).encode()
    folder = f"Common-Room-{version}-portable"
    DIST.mkdir(exist_ok=True)
    output = DIST / (folder + ".zip")
    with tempfile.TemporaryDirectory(dir=DIST) as scratch:
        archive = Path(scratch) / output.name
        with zipfile.ZipFile(archive, "w") as package:
            for name, content in sorted(files.items()):
                # ZipInfo defaults to a fixed date. Set Unix modes even on Windows.
                entry = zipfile.ZipInfo(f"{folder}/{name}")
                entry.create_system = 3
                entry.external_attr = (0o100755 if name.endswith(".sh") else 0o100644) << 16
                package.writestr(entry, content, zipfile.ZIP_DEFLATED, compresslevel=9)
        with zipfile.ZipFile(archive) as package:
            if package.testzip() is not None:
                raise SystemExit("ZIP integrity check failed.")
        digest = f"{hashlib.sha256(archive.read_bytes()).hexdigest()}  {output.name}\n"
        archive.replace(output)
        checksum = Path(scratch) / (output.name + ".sha256")
        checksum.write_bytes(digest.encode())
        checksum.replace(DIST / checksum.name)
    print(digest, end="")


if __name__ == "__main__":
    portable()

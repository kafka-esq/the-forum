"""Build from a Git checkout after npm ci --ignore-scripts and node build.mjs."""
import hashlib
import json
from pathlib import Path
import re
import posixpath
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
# Never copy an entire working directory, profile or dependency tree.
TOP = set("""
.gitattributes .gitignore CLI.md CONSTITUTION.md GOVERNANCE.md PROTOCOL.md README.md
Common-Room-Client.html Common-Room.html Governance-Lab.html Memory-Lab.html
advanced.html index.html app.webmanifest
apple-touch-icon.png icon-192.png icon-512.png build.mjs peer.mjs carrier.mjs sw.js
package-lock.json package.json
""".split())
LAUNCHERS = {"Start-Common-Room." + suffix for suffix in ("sh", "command", "cmd")}
BOARD = {"board/" + name for name in
         "README.md reader.py server.mjs board.js board.css index.html example.html".split()}
CLIENT = {"src/" + name for name in
          "client.html client.js client.css conversation.js screen.js pair.js desktop.js courier.mjs valley.svg launch.mjs direct.js pocket.js group-room.js group-wire.js group-view.js handoff.mjs handoff.js".split()}
PACKAGING = {"packaging/" + name for name in
             set("START-HERE.txt RIGHTS.txt build-linux.sh build-portable.py protocol-kit.json build-web.mjs check-executable.mjs check-notices.mjs entry.mjs sea.json".split()) | LAUNCHERS}
DEPENDENCIES = {
    "tweetnacl": ("1.0.3", "nacl-fast.js", "LICENSE"),
    "qrcode-generator": ("2.0.4", "dist/qrcode.js"),
    "jsqr": ("1.4.0", "dist/jsQR.js", "LICENSE"),
}
SOURCE = re.compile(
    r"(?:src/[a-z0-9-]+\.(?:mjs|js|css|html|svg)|test/[a-z0-9-]+\.test\.mjs|browser-tests/[a-z0-9-]+\.py"
    r"|research/[a-z0-9-]+\.(?:md|mjs)"
    r"|docs/images/[a-z0-9-]+\.(?:jpg|png|svg)"
    r"|docs/[A-Za-z0-9-]+\.(?:md|svg|pdf)|bench/[A-Za-z0-9-]+\.(?:md|mjs|svg)"
    r"|bench/results/(?:governance|live|memory|mesh|preservation|recall|run|serial|slow|system)(?:-v[0-9]+)?-[0-9]+\.json)"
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
    if manifest["dependencies"] != {name: spec[0] for name, spec in DEPENDENCIES.items()}:
        raise SystemExit("Update the portable dependency list and licence notices.")
    runtime = {"docs/qr-notices.md", "docs/device-check.html"}
    for name, (pin, *assets) in DEPENDENCIES.items():
        prefix = f"node_modules/{name}/"
        dep = json.loads(read(prefix + "package.json"))
        if dep["name"] != name or dep["version"] != pin:
            raise SystemExit(f"Expected {name}@{pin}. Run npm ci --ignore-scripts.")
        runtime.update(prefix + asset for asset in ["package.json", *assets])
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
    names = set(json.loads(read("packaging/protocol-kit.json"))) | {"interop/README.md","interop/desktop.mjs","interop/mail.py","interop/travel.py","interop/pocket.py","interop/pocket.md"} | TOP | PACKAGING | BOARD | CLIENT | runtime | {n for n in tracked if SOURCE.fullmatch(n)}
    if (ROOT / "BETA.md").exists():
        names.add("BETA.md")
    missing = set(json.loads(read("packaging/sea.json"))["assets"].values()) - names
    if missing:
        raise SystemExit(f"Missing tracked runtime files: {sorted(missing)}")
    files = {name: read(name) for name in names}
    for name in LAUNCHERS:
        files[name] = files["packaging/" + name]
    guide = "BETA.md" if "BETA.md" in files else "CLI.md"
    files["START-HERE.txt"] = f"""THE FORUM  /  {version}                                     Portable

Extract the whole folder. Choose one of the following ways to start.

BROWSER CLIENT

Open Common-Room-Client.html in a supported browser. Try Show me around,
or start a conversation with one person on the same private network.
Choose Link to my computer for your main group, inbox and vote.
See docs/linked-devices.md for the required private HTTPS setup.
For public reading choose Website boards. See docs/website-boards.md.
For an offline two-device worksheet open docs/device-check.html.
For optional reconnection without scanning see docs/meet.md.
To try the separate Python terminal client see interop/live.md.
Standalone conversations have their own browser identity and history. Keep using
the same browser profile. Clearing its storage can erase your history.

DESKTOP GROUP

Use Node.js 24 or later, or Node.js 22.13+ in the 22.x series.
Runtime dependencies are included. No package download is needed.
See docs/qr-notices.md for QR library credits and licences.

    Windows     Start-Common-Room.cmd
    macOS       Start-Common-Room.command
    Linux       Start-Common-Room.sh

Open the launcher for your system. You can also run node peer.mjs app
in a terminal in the extracted folder. Leave the app running.

Everyone needs a computer on a shared private network. Choose a name.
One person starts the group. Everyone else selects Join a group and
sends their card privately to the organizer. The organizer adds the
cards and shares one invitation with everyone.

Compare every name and all five blocks of the group code in person
or on a call. Join only if they match on every computer. See {guide}.

Open the same launcher to return. The hidden .relay directory stores
your keys and messages. Never share your used folder or private links.
To move a desktop account choose Settings, Back up or move, then Quit
for backup. Reopen the app to save and check an encrypted file. Keep
the original stopped when restoring. See docs/backup.md for pictures.

See docs/personal-controls.md to mute someone in one space, pause
incoming private mail or check a signed post file. To restore an
expired post or reply, see Saved posts, Missing posts and docs/find-post.md.

MORE OPTIONS

    node peer.mjs app --setup      Review setup or change your address
    node peer.mjs app --offline    Work away from your network
    node peer.mjs demo             Try three local peers
    node board/server.mjs          Try the separate website board

Stop a running peer with Ctrl+C. See CLI.md for command-line help and
board/README.md for the website example and embedding instructions.

Use sample messages on a trusted network. All members can read group
posts. The website board operator can read posts on that board.
This software has not had an independent security audit.

Open Common-Room.html for a separate browser simulation.
SHA256SUMS lists the SHA-256 digest of each extracted file.
https://github.com/kafka-esq/the-forum
""".encode()
    archive_folder(files, f"The-Forum-{version}-portable")
    protocol_kit(files, version)
    kit_files = BOARD | {
        "docs/first-conversation.md", "docs/images/first-invite.png", "docs/images/profile-restore.png", "docs/images/connect-together.png",
        "docs/images/group-board.png", "docs/images/group-connect.png", "docs/images/one-post.png",
        "docs/images/contact-link.png", "docs/images/contact-return.png", "docs/images/check-sharing.png",
        "docs/board-protocol.md", "docs/reader.md", "docs/personal-controls.md",
        "docs/website-boards.md", "docs/images/website-boards.png", "docs/device-check.html",
        "src/follow.mjs", "test/follow.test.mjs",
        "docs/meet.md", "docs/images/meet.png", "src/meet-server.mjs", "test/meet-server.test.mjs",
        "src/meet.mjs", "src/site-link.mjs", "docs/images/relay.png",
        "docs/images/personal-controls.png", "src/record.mjs", "test/record.test.mjs", "src/core.mjs", "src/device-lock.mjs", "src/courier.mjs",
        "carrier.mjs", "test/board.test.mjs", "test/threads.test.mjs", "browser-tests/board.py", "docs/carriers.md",
        "docs/browser-protocol.md", "test/courier.test.mjs", "docs/qr-notices.md"
    }
    site = {name: files[name] for name in kit_files}
    for name in list(site):
        if name.startswith("docs/") and name.endswith(".md"):
            site[name] = site[name].replace(
                b"(../PROTOCOL.md", b"(https://github.com/kafka-esq/the-forum/blob/main/PROTOCOL.md")
    # Generate the PWA into the build directory, then copy only its public assets.
    subprocess.run(["node", "packaging/build-web.mjs"], cwd=ROOT, check=True)
    for name in ("Common-Room.html", "Memory-Lab.html", "Governance-Lab.html",
                 "app.webmanifest", "apple-touch-icon.png", "icon-192.png",
                 "icon-512.png", "index.html", "sw.js"):
        site["web/" + name] = read("dist/web/" + name)
    if site["web/index.html"] != files["Common-Room-Client.html"]:
        raise SystemExit("Rebuild the portable client before packaging.")
    site["TWEETNACL-LICENSE.txt"] = files["node_modules/tweetnacl/LICENSE"]
    site["START-HERE.txt"] = f"""THE FORUM  /  {version}                         Website kit

Choose either component independently. Use sample data in this beta.

1. EMBED A BOARD
From this extracted folder, with Node.js 24 or later, run

    node board/server.mjs

Open http://127.0.0.1:8090/example and enter the invitation from the
terminal. Select Embed this board on your site for an iframe example.
See board/README.md for HTTPS, allowed origins and storage. Readers
can also open the board directly. See docs/reader.md for a second client.

Website boards are private by default. To share a new public discussion
with independent readers, see docs/website-boards.md. Keep the sample
data separate. Open docs/device-check.html locally for a two-device trial.

The operator can read and retain posts. The data folder .board-data
contains private settings and history. Never publish the kit directory.

2. HOST THE BROWSER CLIENT
Serve only the contents of web/ at the root of a separate dedicated
HTTPS origin. Open that address in a supported browser, then install
or add it to the home screen where available. After the first load,
try an offline reload before relying on the device. See docs/first-conversation.md
to start with a friend and invite a third person. See docs/browser-protocol.md
for storage limits. Browser data loss can destroy keys and conversations.

The browser app supports pairs and three-person conversations. It is
separate from the website board. Never add third-party scripts.
See docs/carriers.md for transfers over a text link.

For optional reconnection without scanning on the same private site,
read docs/meet.md before trying node src/meet-server.mjs on loopback.
The host can see which addresses meet and when. Use only sample data.
Optional encrypted message forwarding is off by default. The operator
can opt in with FORUM_RELAY=1. Both people must choose Connect via this
site. Read docs/meet.md for the privacy implications, limits and setup.

TweetNaCl.js is bundled in the browser client. See TWEETNACL-LICENSE.txt.
See docs/qr-notices.md for QR library credits and licences.
The original code has no project-wide open-source licence grant yet.
Development notes and full tests are at https://github.com/kafka-esq/the-forum
""".encode()
    archive_folder(site, f"The-Forum-{version}-website")


def protocol_kit(files, version):
    # This allowlist also records the proposed boundary for independent clients.
    names = json.loads(files["packaging/protocol-kit.json"])
    if not names or names != sorted(set(names)):
        raise SystemExit("Review protocol-kit.json for repeated or missing files.")
    kit = {name: files[name] for name in names}
    for name in names:
        if not name.endswith(".md"):
            continue
        def link(match):
            href = match[1]
            if href.startswith(("https:", "http:", "#", "mailto:")):
                return match[0]
            path, sep, fragment = href.partition("#")
            dest = posixpath.normpath(posixpath.join(posixpath.dirname(name), path))
            if dest in kit:
                return match[0]
            if dest.startswith("../") or dest not in files:
                raise SystemExit(f"Unknown kit link in {name}: {href}")
            return "](https://github.com/kafka-esq/the-forum/blob/main/" + dest + sep + fragment + ")"
        kit[name] = re.sub(r"\]\(([^) ]+)\)", link, kit[name].decode()).encode()
    kit["START-HERE.txt"] = f"""THE FORUM  /  {version}                         Protocol kit

A testable subset for authors of independent clients. No website, account,
npm install or connection to The Forum is needed to run the Node.js tests.
With Node.js 24 or later, use this directory as your working directory.

    node --test

Begin with PROTOCOL.md and test/threads.test.mjs. For public discussions,
see docs/board-protocol.md and src/follow.mjs. For browser profile handoff
see docs/browser-protocol.md and interop/pocket.md. For existing pair and
three-person groups use interop/travel.py. Python examples need the
separate dependencies in their guides. interop/mail.py supplies helpers.
Its optional desktop comparison needs the full repository.

For live conversations with the browser, start with interop/live.md.
The Python client uses Chromium for direct WebRTC and aiohttp for the
optional site relay. You can exchange cards and use the relay without
installing Chromium. Install dependencies as described in the guide.
Run the offline Python checks with
    python3 -B -m unittest discover -s interop -p 'test_*.py'

This kit does not connect separate membership systems. A client must
implement admission and transport as well as verify the signed bytes.
Use disposable keys and test messages. The proposed Apache-2.0 terms
await rights-holder confirmation. This preview grants no new rights.
""".encode()
    archive_folder(kit, f"The-Forum-{version}-protocol-kit")


def archive_folder(files, folder):
    files["RIGHTS.txt"] = read("packaging/RIGHTS.txt")
    files["PROTOCOL-FILES.json"] = read("packaging/protocol-kit.json")
    files["START-HERE.txt"] += b"\nSee RIGHTS.txt for software notices and the pending licence decision.\n"
    files["SHA256SUMS"] = "".join(
        f"{hashlib.sha256(files[name]).hexdigest()}  {name}\n" for name in sorted(files)
    ).encode()
    DIST.mkdir(exist_ok=True)
    output = DIST / (folder + ".zip")
    with tempfile.TemporaryDirectory(dir=DIST) as scratch:
        archive = Path(scratch) / output.name
        with zipfile.ZipFile(archive, "w") as package:
            for name, content in sorted(files.items()):
                # ZipInfo defaults to a fixed date. Set Unix modes even on Windows.
                entry = zipfile.ZipInfo(f"{folder}/{name}")
                entry.create_system = 3
                entry.external_attr = (0o100755 if name.endswith((".sh", ".command", ".cmd")) else 0o100644) << 16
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

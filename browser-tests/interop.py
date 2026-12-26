"""Exercise the independent Python file client against the actual offline PWA."""
import ctypes as c
import os
import secrets
import subprocess
import sys
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from client import Quiet, WEB, click, post, room

ROOT = Path(__file__).resolve().parents[1]
CLIENT = ROOT / "interop" / "pocket.py"


def cli(profile, *args, text="", bad=False):
    result = subprocess.run([sys.executable, "-B", CLIENT, profile, *args], input=text,
                            encoding="utf-8", capture_output=True, timeout=15)
    assert "Traceback" not in result.stderr
    if bad:
        assert result.returncode == 1 and not result.stdout
        return result.stderr
    assert result.returncode == 0, result.stderr
    return result.stdout


def download(page, path):
    with page.expect_download() as event:
        click(page, "download", "#sheet")
    event.value.save_as(path)
    page.click("#dismiss")


def receive(page, path):
    click(page, "info", "#title")
    click(page, "receive", "#sheet")
    page.set_input_files("#pick-code", path)
    click(page, "import", "#sheet")


def exchange(page, folder):
    profile, stranger = folder / "pair", folder / "other"
    browser_card, python_card = folder / "browser.txt", folder / "python.txt"
    incoming, outgoing = folder / "from-browser.txt", folder / "from-python.txt"
    other_card, reply = folder / "other.txt", folder / "reply.txt"
    cli(profile, "init", "Mira")
    cli(profile, "init", "Replace", bad=True)
    comparison = cli(profile, "card", python_card)
    cli(profile, "card", python_card, bad=True)
    own = cli(profile, "pair", python_card, bad=True)
    assert "other person" in own and not (profile / "contacts.json").exists()
    cli(stranger, "init", "Mira")
    cli(stranger, "card", other_card)
    assert python_card.read_bytes() != other_card.read_bytes()

    page.fill("#nickname", "Élise")
    page.click("#register button")
    page.wait_for_selector("#layout")
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    page.context.set_offline(True)
    page.reload()
    page.wait_for_selector("#layout")
    click(page, "exchange")
    click(page, "card", "#sheet")
    code = page.locator("#sheet .pair-code").inner_text()
    download(page, browser_card)
    assert code in cli(profile, "pair", browser_card)
    assert not (profile / "contacts.json").exists()
    cli(profile, "pair", browser_card, "--code", "0000", bad=True)
    assert not (profile / "contacts.json").exists()
    cli(profile, "pair", browser_card, "--code", code)
    cli(profile, "pair", browser_card, "--code", code, bad=True)
    click(page, "paste-invite")
    page.set_input_files("#pick-code", python_card)
    expect(page.locator("#sheet-title")).to_have_text("Add Mira?")
    assert page.locator("#sheet .pair-code").inner_text() in comparison
    click(page, "add-card")
    expect(page.locator("#sheet-title")).to_contain_text("Connected with")
    click(page, "close", "#sheet")
    print("PASS offline PWA and Python pair using signed cards, matching codes and explicit pinning")

    first = "Café 🌿 Ніч"
    second = "Which path?"
    post(page, first)
    room(page, "Board")
    post(page, second)
    click(page, "info", "#title")
    click(page, "pack", "#sheet")
    download(page, incoming)
    cli(stranger, "read", incoming, bad=True)  # unpaired
    cli(stranger, "pair", browser_card, "--code", code)
    assert "different pair" in cli(stranger, "read", incoming, bad=True)
    assert first.encode() not in incoming.read_bytes()
    transcript = cli(profile, "read", incoming)
    assert first in transcript and second in transcript and transcript.count("Élise") == 2
    print("PASS two browser posts read by Python after restart, unpaired and wrong-profile rejection")

    chat = "I can meet at noon."
    cli(profile, "write", outgoing, text=chat)
    assert outgoing.read_bytes().startswith(b"CRP2.") and chat.encode() not in outgoing.read_bytes()
    for _ in range(2):
        receive(page, outgoing)
        expect(page.locator("#messages .bubble").filter(has_text=chat)).to_have_count(1)
    cli(profile, "write", reply, "--reply-to", incoming, "--number", "3", text="Missing", bad=True)
    assert not reply.exists()
    cli(profile, "write", reply, "--reply-to", incoming, "--number", "2", text="La rivière 🌳")
    receive(page, reply)
    expect(page.locator("#conversation-name")).to_contain_text("Board")
    expect(page.locator(".topic .response")).to_contain_text("La rivière 🌳")
    page.reload()
    page.wait_for_selector("#layout")
    room(page, "Board")
    expect(page.locator(".topic .response")).to_contain_text("La rivière 🌳")
    click(page, "info", "#title")
    click(page, "pack", "#sheet")
    complete = folder / "complete.txt"
    download(page, complete)
    transcript = cli(profile, "read", complete)
    assert len(transcript.splitlines()) == 4 and 'board reply to 2 | You | "La rivière 🌳"' in transcript
    assert 'chat | You | "' + chat + '"' in transcript
    print("PASS Python chat and board reply imported, replay ignored, all four signed posts verified after offline reload")

    damaged = folder / "damaged.txt"
    raw = incoming.read_bytes()
    i = len(raw) // 2
    damaged.write_bytes(raw[:i] + (b"A" if raw[i:i+1] != b"A" else b"B") + raw[i+1:])
    cli(profile, "read", damaged, bad=True)
    damaged.write_bytes(raw + b"=")
    cli(profile, "read", damaged, bad=True)
    damaged.write_bytes(b"x" * 2097153)
    cli(profile, "read", damaged, bad=True)
    damaged.unlink()
    cli(profile, "write", damaged, text="🌿" * 1001, bad=True)
    cli(profile, "write", damaged, text="界" * 2000 + "\nsecond", bad=True)
    assert not damaged.exists()
    cli(profile, "write", damaged, "--board", text="界" * 2000 + "\n")
    assert damaged.stat().st_mode & 0o077 == 0
    (profile / "contacts.json").write_bytes((stranger / "contacts.json").read_bytes())
    cli(profile, "write", folder / "mixed.txt", text="do not send", bad=True)
    assert not (folder / "mixed.txt").exists()
    print("PASS tampering, noncanonical encoding, byte and UTF-16 bounds, mixed profile and contact files")


def batch_checks(folder):
    # A real contact can sign an envelope even when it contains malformed
    # records. Build those fixtures with disposable offline keys only.
    sys.path.insert(0, str(CLIENT.parent))
    from pocket import Profile, UPDATE, decode, digest, encode, signed_code, sodium, wire

    local, remote = folder / "local", folder / "remote"
    sender = Profile(remote, "Sender")
    recipient = Profile(local, "Reader")
    for origin, destination in [(sender, recipient), (recipient, sender)]:
        card = signed_code(b"CRC2.", origin.card, origin.signer)
        target = folder / "card.txt"
        target.write_bytes(card)
        cli(destination.pin.parent, "pair", target, "--code", decode(origin.me)[:10].hex(" ", 2).upper())
    sender.connect()

    def post(room, text):
        body = ["relay.post.v1", room, sender.me, 42, None, text]
        return dict(id=digest(body), room=room, author=sender.me, time=42, parent=None,
                    content=text, signature=encode(sender.signer.sign(wire(body))))

    def send(records, to=recipient.me):
        plain = wire([UPDATE, sender.me, to, records])
        nonce = secrets.token_bytes(24)
        out = c.create_string_buffer(len(plain) + 16)
        result = sodium.crypto_box_easy(out, plain, len(plain), nonce, sender.public, sender.secret)
        assert result == 0
        payload = [UPDATE, sender.me, recipient.me, encode(nonce), encode(out.raw)]
        target = folder / "batch.txt"
        target.write_bytes(signed_code(b"CRP2.", payload, sender.signer))
        return target

    good = post(sender.rooms["chat"], "Valid first record")
    other = post(sender.rooms["board"], "Another")
    assert cli(local, "read", send([good, good])).count("Valid first record") == 1
    for invalid in (dict(other, signature=good["signature"]), dict(other, time=True),
                    dict(other, extra=True), post("foreign", "Wrong room")):
        cli(local, "read", send([good, invalid]), bad=True)
    cli(local, "read", send([good], to=sender.me), bad=True)
    print("PASS signed batches checked as a whole, duplicate IDs, bad inner address, records and membership")


def trial():
    assert (WEB / "index.html").is_file(), "Run npm run build:web first"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(WEB))) as web, sync_playwright() as pw:
        Thread(target=web.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        try:
            page = browser.new_page(viewport={"width": 1150, "height": 880})
            page.set_default_timeout(9000)
            page.goto(f"http://127.0.0.1:{web.server_port}/")
            with TemporaryDirectory() as tmp:
                exchange(page, Path(tmp))
                batch_checks(Path(tmp))
        finally:
            browser.close()
            web.shutdown()


if __name__ == "__main__":
    trial()

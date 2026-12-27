"""Check how two distinct, approved contacts with the same name appear in the PWA."""
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
import os

from playwright.sync_api import sync_playwright, expect
from client import Quiet, WEB, click, fits, post


def saved_contacts(page, *, rename=False):
    """Change just the first disposable contact on disk, leaving the review open."""
    return page.evaluate("""rename => new Promise((resolve, reject) => {
        const req = indexedDB.open('common-room-pocket-v2');
        req.onupgradeneeded = () => req.transaction.abort();
        req.onerror = () => reject(Error('Missing test profile'));
        req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('contacts', rename ? 'readwrite' : 'readonly');
            const store = tx.objectStore('contacts');
            const read = store.getAll();
            read.onsuccess = () => {
                if (!rename) return;
                const first = read.result.find(c => c.name === 'Taylor');
                if (!first) return tx.abort();
                first.name = 'Updated Taylor';
                store.put(first);
            };
            tx.oncomplete = () => { db.close(); resolve(read.result); };
            tx.onabort = () => { db.close(); reject(Error('Could not inspect test contacts')); };
        };
    })""", rename)


def trial():
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(WEB))) as web, sync_playwright() as pw:
        Thread(target=web.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))

        def profile(name):
            page = browser.new_page(viewport={'width': 1100, 'height': 870})
            page.set_default_timeout(8000)
            page.goto(f'http://127.0.0.1:{web.server_port}/')
            page.fill('#nickname', name)
            page.click('#register button')
            page.wait_for_selector('#layout')
            return page

        viewer = profile('Lee')
        contacts = []
        for name in ['Taylor', 'TAYLOR']:
            remote = profile(name)
            click(remote, 'exchange')
            click(remote, 'card', '#sheet')
            code = remote.locator('#outgoing').input_value()
            label = remote.locator('.pair-code').inner_text()[:9] + ' · ' + name
            contacts.append((code, label))
        first, other = contacts

        def review(card, warning, *, known=False):
            click(viewer, 'new')
            click(viewer, 'receive', '#sheet')
            viewer.fill('#input-code', card[0])
            viewer.click('#paste button')
            expect(viewer.locator('[data-act=open-contact]' if known else '[data-act=add-card]')).to_be_visible()
            if known:
                expect(viewer.locator('[data-act=add-card]')).to_have_count(0)
                expect(viewer.locator('#sheet')).to_contain_text(card[1])
            expect(viewer.get_by_text('Same name, different identity.')).to_have_count(int(warning))

        def accept():
            click(viewer, 'add-card')
            expect(viewer.locator('#sheet-title')).to_contain_text('Contact saved')
            click(viewer, 'close', '#sheet')

        review(first, False)
        accept()
        post(viewer, 'Only for the first Taylor.')
        review(other, True)
        click(viewer, 'close', '#sheet')
        expect(viewer.locator('#list [data-act=open]')).to_have_count(2)
        review(other, True)
        accept()
        expect(viewer.locator('#conversation-name')).to_have_text(other[1])
        expect(viewer.locator('#messages')).not_to_contain_text('Only for the first Taylor.')
        post(viewer, 'Only for the second Taylor.')
        viewer.reload()
        viewer.wait_for_selector('#list [data-act=open]')
        review(first, False, known=True)
        click(viewer, 'close', '#sheet')
        expect(viewer.locator('#conversation-name')).to_have_text(other[1])
        viewer.fill('#write', 'Unsent note for the second person')
        review(first, False, known=True)
        click(viewer, 'open-contact', '#sheet')
        expect(viewer.locator('#conversation-name')).to_have_text(first[1])
        expect(viewer.locator('#write')).to_have_value('')
        review(other, False, known=True)
        click(viewer, 'open-contact', '#sheet')
        expect(viewer.locator('#conversation-name')).to_have_text(other[1])
        expect(viewer.locator('#write')).to_have_value('Unsent note for the second person')
        expect(viewer.locator('#list [data-act=open]')).to_have_count(4)
        print('PASS cancelling a known card kept the old destination and switching preserved both drafts')
        click(viewer, 'new', '#list')
        click(viewer, 'exchange', '#sheet')
        for _, label in contacts:
            expect(viewer.locator('#sheet-body')).to_contain_text('Send to ' + label)
        viewer.click('#dismiss')
        viewer.set_viewport_size({'width': 320, 'height': 780})
        for i, (_, label) in enumerate(contacts):
            if viewer.locator('#title [data-act=back]').is_visible():
                click(viewer, 'back')
            viewer.locator('#list [data-act=open]').filter(has_text=label).first.click()
            expect(viewer.locator('#conversation-name')).to_have_text(label)
            expect(viewer.locator('#messages')).to_contain_text(['first Taylor', 'second Taylor'][i])
            expect(viewer.locator('#messages')).not_to_contain_text(['second Taylor', 'first Taylor'][i])
            fits(viewer)
        print('PASS same-name warning, cancellation, existing card, distinct labels on reload, separate histories and file destinations')

        # A card that matched at preview time is no longer current at confirmation.
        viewer.set_viewport_size({'width': 1100, 'height': 870})
        active = viewer.locator('#list [data-act=open][aria-current=true]')
        selected = active.get_attribute('data-key')
        assert selected
        review(first, False, known=True)
        changed = saved_contacts(viewer, rename=True)
        assert sorted(c['name'] for c in changed) == ['TAYLOR', 'Updated Taylor']
        click(viewer, 'open-contact', '#sheet')
        expect(viewer.locator('#problem')).to_contain_text('This saved contact changed')
        expect(viewer.locator('[data-act=add-card]')).to_have_count(0)
        click(viewer, 'close', '#sheet')
        expect(active).to_have_attribute('data-key', selected)
        expect(viewer.locator('#conversation-name')).to_have_text(other[1])
        expect(viewer.locator('#write')).to_have_value('Unsent note for the second person')
        assert viewer.evaluate("JSON.parse(localStorage.getItem('cr-pocket-last-room'))") == selected
        assert saved_contacts(viewer) == changed
        print('PASS late contact change refused without replacing a contact, room selection or draft')
        browser.close()


if __name__ == '__main__':
    trial()

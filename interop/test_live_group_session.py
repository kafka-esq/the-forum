"""Repeated local choices under one profile lock, with real consent records."""
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from live import choose
import live_group_files as files
from live_group_ui import menu
import live_groups as groups
from pocket import Refuse
from test_live_store import attach, temporary


def setup_session(store, *answers):
    with patch('builtins.input', side_effect=answers), patch('sys.stdout', new_callable=StringIO) as out:
        menu(store, choose, guided=True)
        return out.getvalue()


class OfflineSetup(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.host, self.a, self.b = map(temporary, ('Host', 'Ash', 'Lee'))
        self.guests = sorted((self.a, self.b), key=lambda person: person.owner[1])
        for guest in self.guests:
            attach(self.host, guest)
            attach(guest, self.host)
        self.room = groups.create(self.host, [g.owner[1] for g in self.guests], 'Tuesday', 'chat')

    def test_cancelled_save_then_reopen_without_signing(self):
        path = self.folder / 'offer'
        path.write_bytes(files.pack(self.host, self.room, self.a.owner[1]))
        self.a.commit = Mock()
        with patch.object(groups, 'decide') as decide:
            # After cancelling the preview, Open membership file must still be number 2.
            setup_session(self.a, '2', str(path), '', '2', str(path), 'save', '', '')
            decide.assert_not_called()
        self.a.commit.assert_called_once()
        self.assertEqual(groups.status(self.a, self.a.data[6][0]), 'offer')
        self.assertIsNone(groups.visible(self.a, self.room, self.host.owner[1]))

    def test_failed_write_aborts_without_advancing(self):
        files.import_file(self.a, files.pack(self.host, self.room, self.a.owner[1]))
        self.a.commit = Mock(side_effect=Refuse('Write failed'))
        with self.assertRaisesRegex(Refuse, 'Write failed'):
            setup_session(self.a, '1', 'introduce')
        self.assertEqual(groups.status(self.a, self.a.data[6][0]), 'offer')

    def test_bad_selection_and_file_retry_without_saving(self):
        missing, invalid, other = (self.folder / name for name in ('missing', 'invalid', 'other'))
        invalid.write_bytes(b'not a membership file')
        other.write_bytes(files.pack(self.host, self.room, self.b.owner[1]))
        self.a.commit = Mock()
        text = setup_session(self.a, 'bad', '42', '2', str(missing), '2', str(invalid), '2', str(other), '')
        self.assertEqual(text.count('Choose a number from the list'), 2)
        self.assertIn('Could not read', text)
        self.assertEqual(text.count('Could not verify'), 2)
        self.assertNotIn('Tuesday', text)
        self.a.commit.assert_not_called()
        self.assertFalse(self.a.data[6])

    def test_stale_profile_and_failed_import_are_fatal(self):
        path = self.folder / 'offer'
        path.write_bytes(files.pack(self.host, self.room, self.a.owner[1]))
        stale = Refuse('Profile changed')
        with patch.object(self.a, 'verify_current', side_effect=[None, stale, stale]):
            with self.assertRaisesRegex(Refuse, 'Profile changed'):
                setup_session(self.a, '2', str(path))
        self.a.commit = Mock(side_effect=OSError('Write failed'))
        with self.assertRaisesRegex(OSError, 'Write failed'):
            setup_session(self.a, '2', str(path), 'save')
        self.assertFalse(self.a.data[6])

    def test_cancelled_recipient_and_path_never_pack(self):
        with patch.object(files, 'pack') as pack:
            setup_session(self.host, '1', 'send', '99', '1', '',
                          '1', 'send', '2', 'confirm', '', '')
            pack.assert_not_called()
        self.assertFalse(list(self.folder.iterdir()))

    def test_parallel_rosters_and_two_final_files(self):
        for guest in self.guests:
            files.import_file(guest, files.pack(self.host, self.room, guest.owner[1]))
            groups.decide(guest, self.room, 'introduce')
            files.import_file(self.host, files.pack(guest, self.room, self.host.owner[1]))

        replies, finals = [], []
        for index, guest in enumerate(self.guests):
            # Both rosters go out before either decision returns.
            files.import_file(guest, files.pack(self.host, self.room, guest.owner[1]))
            replies.append(str(self.folder / f'reply{index}'))
            finals.append(str(self.folder / f'final{index}'))
            setup_session(guest, '1', 'join', 'send', 'confirm', replies[index], '')
            self.assertNotIn(self.room, guest.rooms)

        setup_session(self.host, '3', replies[0], 'save', '', '3', replies[1], 'save',
                      'send', '1', 'confirm', finals[0], '1', 'send', '2', 'confirm', finals[1], '')
        self.assertIn(self.room, self.host.rooms)
        for guest, final in zip(self.guests, finals):
            setup_session(guest, '3', final, 'save', '')
            self.assertIn(self.room, guest.rooms)
            self.assertEqual(list(guest.people), [self.host.owner[1]])


if __name__ == '__main__':
    unittest.main()

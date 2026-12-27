"""Terminal choices with disposable profiles and signed consent records."""
from io import StringIO
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from live import choose
from live_group_ui import menu, summary
import live_groups as groups
from pocket import Refuse, label
from test_live_store import attach, temporary


def show(store, *answers, session=None):
    with patch('builtins.input', side_effect=answers), patch('sys.stdout', new_callable=StringIO) as out:
        menu(store, choose, session)
        return out.getvalue()


def direct(contact):
    return SimpleNamespace(contact=contact, sync=SimpleNamespace(membership=False), decide=Mock())


class GroupMenu(unittest.TestCase):
    def setUp(self):
        self.host, self.me, self.other = map(temporary, ('Host', 'Ash', 'Ash'))
        for guest in (self.me, self.other):
            attach(self.host, guest)
            attach(guest, self.host)
        self.creator = self.host.owner[1]
        self.link = direct(self.me.people[self.creator])

    def exchange(self, sender, recipient):
        state = groups.visible(sender, self.room, recipient.owner[1])
        self.assertTrue(groups.accept(recipient, sender.owner[1], state))

    def invite(self):
        text = show(self.host, '1', '1', '1', '2', '  Board "A"  ', 'create')
        for guest in (self.me, self.other):
            self.assertIn(label(guest.owner), text)
        self.room, state, _, _ = self.host.data[6][0]
        self.assertEqual((state['name'], state['format']), ('Board "A"', 'board'))
        self.exchange(self.host, self.me)

    def review(self):
        self.invite()
        show(self.me, '1', 'introduce')
        self.exchange(self.me, self.host)
        self.exchange(self.host, self.other)
        show(self.other, '1', 'introduce')
        self.exchange(self.other, self.host)
        self.exchange(self.host, self.me)

    def test_cancel_or_typo_before_creation(self):
        self.assertIn('Save two', show(self.me, '1'))
        for answers in [('',), ('1', '1', '2'), ('1', '1', '1', '2', 'x' * 41),
                        ('1', '1', '1', '1', 'Group', 'crete')]:
            show(self.host, *answers)
            self.assertFalse(self.host.data[6])

    def test_read_approve_review_and_join_are_separate(self):
        self.invite()
        self.assertEqual(summary(self.me), 'Manage groups · 1 invitation')
        for answer in ('', 'join', 'introdce'):
            text = show(self.me, '1', answer)
            self.assertIn(label(self.host.owner), text)
            self.assertNotIn(label(self.other.owner), text)
            self.assertIsNone(groups.visible(self.me, self.room, self.creator))
        show(self.me, '1', 'dismiss')
        self.assertEqual(self.me.data[6], [[self.room, None, None, []]])
        self.assertEqual(summary(self.me), 'Manage groups')

    def test_full_roster_then_local_departure(self):
        self.review()
        self.assertEqual(summary(self.me), 'Manage groups · 1 to review')
        text = show(self.me, '1', 'introduce')
        for member in (self.me, self.host, self.other):
            self.assertIn(label(member.owner), text)
        self.assertIn('1 to review', summary(self.me))
        show(self.me, '1', 'join')
        self.assertNotIn(self.room, self.me.rooms)
        self.exchange(self.me, self.host)
        self.exchange(self.host, self.other)
        show(self.other, '1', 'join')
        self.exchange(self.other, self.host)
        self.exchange(self.host, self.me)
        self.me.write(self.me.rooms[self.room], self.room, 'One post')
        show(self.me, '1', 'dismiss')
        self.assertIn(self.room, self.me.rooms)
        text = show(self.me, '1', 'leave')
        self.assertIn('Others keep', text)
        self.assertFalse(self.me.posts)
        self.assertEqual(self.me.data[6], [[self.room, None, None, []]])

    def test_online_choices_are_scoped_and_errors_propagate(self):
        self.invite()
        organizer = direct(self.host.people[self.me.owner[1]])
        self.assertIn('Waiting', show(self.host, '1', session=organizer))
        for answer in ('', 'wrong'):
            show(self.me, answer, session=self.link)
        text = show(self.me, '1', 'dismiss', session=self.link)
        self.assertNotIn('Start a group', text)
        self.link.decide.assert_not_called()
        show(self.me, '1', 'introduce', session=self.link)
        self.link.decide.assert_called_once_with(self.room, 'introduce')
        self.link.decide.side_effect = Refuse('Write failed')
        with self.assertRaisesRegex(Refuse, 'Write failed'):
            show(self.me, '1', 'introduce', session=self.link)

    def test_review_only_on_organizer_link(self):
        self.review()
        second = attach(self.me, self.other)
        self.assertEqual(summary(self.me, second.other), 'Manage groups')
        hidden = show(self.me, session=direct(second))
        self.assertNotIn('Board', hidden)
        show(self.me, '1', 'join', session=self.link)
        self.link.decide.assert_called_once_with(self.room, 'join')


if __name__ == '__main__':
    unittest.main()

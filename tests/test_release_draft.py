"""Offline GitHub draft checks, with no network or publication permissions."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/delta'))
import build
import prepare


class DraftTests(unittest.TestCase):
    def test_legacy_delta_does_not_build_an_incomplete_community_package(self):
        with patch.object(build, 'git', return_value=b'{"communityLayout":1}'), patch.object(build, 'read_base') as read:
            with self.assertRaisesRegex(ValueError, 'community:build'):
                build.build('base.zip', self.archive, 'community')
            read.assert_not_called()
        with patch.object(build, 'git', return_value=b'{"version":"1.4.7"}'):
            self.assertEqual(build.legacy_package('previous')['version'], '1.4.7')

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.archive = Path(temp.name) / 'update.zip'
        self.archive.write_bytes(b'local fixture')
        self.notes = Path(temp.name) / 'release.md'
        self.notes.write_text(prepare.sha(self.archive), encoding='utf-8')
        self.release = dict(id=1, tag_name='v2.0.0', draft=True, target_commitish='abc',
                            body=self.notes.read_text(), assets=[], html_url='offline')
        self.asset = dict(name=self.archive.name, digest='sha256:' + prepare.sha(self.archive))

    def run_draft(self, replies):
        with patch.object(prepare, 'gh', side_effect=replies) as gh:
            prepare.draft('v2.0.0', 'abc', self.archive, self.notes)
            return [call.args for call in gh.call_args_list]

    def test_create_and_resume(self):
        head = ['{"sha":"abc"}', '[]']
        empty = json.dumps([self.release])
        done = json.dumps(dict(self.release, assets=[self.asset]))
        calls = self.run_draft(head + ['[]', '', empty, '', done, '[]'])
        self.assertEqual(calls[3][:2], ('release', 'create'))
        self.assertIn('--draft', calls[3])
        self.assertEqual(calls[5][:2], ('release', 'upload'))
        calls = self.run_draft(head + [empty, '', done, '[]'])
        self.assertEqual(calls[3][:2], ('release', 'upload'))
        calls = self.run_draft(head + ['[' + done + ']', done, '[]'])
        self.assertTrue(all(call[0] == 'api' for call in calls))

    def test_reject_changed_target_or_tag_after_upload(self):
        for changes, refs in [(dict(target_commitish='other'), '[]'), (dict(tag_name='other'), '[]'),
                              ({}, '[{"ref":"refs/tags/v2.0.0"}]')]:
            done = dict(self.release, assets=[self.asset], **changes)
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.run_draft(['{"sha":"abc"}', '[]', json.dumps([self.release]), '', json.dumps(done), refs])

    def test_resume_only_for_matching_draft_on_main_history(self):
        head = ['{"sha":"new"}', '[]', json.dumps([self.release])]
        done = json.dumps(dict(self.release, assets=[self.asset]))
        calls = self.run_draft(head + ['{"status":"ahead"}', '', done, '[]'])
        self.assertIn('compare/abc...new', calls[3][1])
        self.assertEqual(calls[4][:2], ('release', 'upload'))
        with self.assertRaises(ValueError):
            self.run_draft(head + ['{"status":"diverged"}'])

    def test_reject_changed_notes_even_with_identical_digest(self):
        changed = dict(self.release, body='old notes' + self.release['body'])
        head = ['{"sha":"abc"}', '[]']
        with self.assertRaises(ValueError):
            self.run_draft(head + [json.dumps([changed])])
        with self.assertRaises(ValueError):
            self.run_draft(head + [json.dumps([self.release]), '', json.dumps(dict(changed, assets=[self.asset])), '[]'])

    def test_reject_conflicts_before_upload(self):
        for changes in [dict(draft=False), dict(target_commitish='other'), dict(body='different')]:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.run_draft(['{"sha":"abc"}', '[]', json.dumps([dict(self.release, **changes)])])
        with self.assertRaises(ValueError):
            self.run_draft(['{"sha":"other"}', '[]', '[]'])
        with self.assertRaises(ValueError):
            self.run_draft(['{"sha":"abc"}', '[{"ref":"refs/tags/v2.0.0"}]'])


if __name__ == '__main__':
    unittest.main()

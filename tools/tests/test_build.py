import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from PIL import Image
from build_site import build, last_git_timestamp, managed_directory


class SiteBuildTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name).resolve()
        (self.root / 'assets').mkdir()
        self.photo = self.root / 'assets/photo.png'
        Image.new('RGB', (900, 1300), '#4b7a94').save(self.photo)
        (self.root / '.well-known').mkdir()
        (self.root / '.well-known/assetlinks.json').write_bytes(b'[{"keep":"EXACT"}]\n')
        (self.root / 'app-ads.txt').write_bytes(b'example.com, 123, DIRECT\r\n')
        for page in ('index.html', 'sample-terms.html', 'sample-privacy.html'):
            (self.root / page).write_text('<main>LEGAL TEXT MUST STAY</main>', encoding='utf-8')
        self.data = {'siteSettings': {'logoImage': 'assets/photo.png'},
                     'hero': {'backgroundImage': 'assets/photo.png'},
                     'games': [{'slug': 'sample', 'image': 'assets/photo.png',
                                'screenshots': ['assets/photo.png'], 'terms': {'title': 'Terms'},
                                'links': {'privacyPolicy': 'sample-privacy.html'}}]}
        self.save_data()
        for folder in ('_local-editor', '.git', '.github', 'tools'):
            (self.root / folder).mkdir()
            (self.root / folder / 'private.txt').write_text('MUST NOT PUBLISH', encoding='utf-8')

    def save_data(self):
        (self.root / 'content.json').write_text(json.dumps(self.data), encoding='utf-8')

    def tearDown(self):
        self.temp.cleanup()

    def test_archive_contains_public_files_and_hidden_android_links_only(self):
        before = (self.root / 'content.json').read_bytes()
        archive = self.root / 'deployment.tar'
        stats = build(self.root, archive=archive)
        self.assertEqual(stats['images'], 1)
        self.assertEqual((self.root / 'content.json').read_bytes(), before)
        with tarfile.open(archive) as package:
            raw_names = package.getnames()
            self.assertTrue(all(name.startswith('./') for name in raw_names),
                            'GitHub Pages requires a literal ./ prefix for archive entries')
            self.assertIn('./.well-known/assetlinks.json', raw_names)
            self.assertIn('./index.html', raw_names)
            self.assertTrue(all(not member.pax_headers for member in package.getmembers()))
            names = {name.removeprefix('./') for name in raw_names}
            self.assertTrue(all(member.isfile() for member in package.getmembers()))
            self.assertTrue(all(member.mode == 0o644 for member in package.getmembers()))
            self.assertIn('.well-known/assetlinks.json', names)
            self.assertIn('app-ads.txt', names)
            self.assertIn('assets/optimized/manifest.json', names)
            self.assertIn('sample-privacy.html', names)
            self.assertFalse(any(name.startswith(('_local-editor/', 'tools/', '.git/', '.github/')) for name in names))
        for name in ('app-ads.txt', '.well-known/assetlinks.json', 'sample-terms.html', 'sample-privacy.html'):
            self.assertEqual((self.root / name).read_bytes(), (self.root / '_site' / name).read_bytes())
        if os.name == 'posix':
            output = self.root / '_site'
            self.assertEqual(output.stat().st_mode & 0o777, 0o755)
            for path in output.rglob('*'):
                expected = 0o755 if path.is_dir() else 0o644
                self.assertEqual(path.stat().st_mode & 0o777, expected, str(path))

    def test_cache_reuses_unchanged_images_and_removes_old_generated_versions(self):
        build(self.root)
        manifest = self.root / '_site/assets/optimized/manifest.json'
        old = json.loads(manifest.read_text())['images']['assets/photo.png']['src']
        self.assertEqual(build(self.root)['cacheHits'], 1)
        Image.new('RGB', (900, 1300), '#923f68').save(self.photo)
        self.assertEqual(build(self.root)['cacheHits'], 0)
        new = json.loads(manifest.read_text())['images']['assets/photo.png']['src']
        self.assertNotEqual(old, new)
        self.assertFalse((self.root / '_site' / old).exists())

    def test_replacement_tiff_is_resolved_without_editing_source_json(self):
        Image.new('RGB', (800, 1200), '#4364a9').save(self.root / 'assets/photo.tiff')
        self.photo.unlink()
        build(self.root)
        output = json.loads((self.root / '_site/content.json').read_text())
        self.assertEqual(output['games'][0]['screenshots'], ['assets/photo.tiff'])
        original = json.loads((self.root / 'content.json').read_text())
        self.assertEqual(original['games'][0]['screenshots'], ['assets/photo.png'])

    def test_failed_build_leaves_previous_output_and_legal_pages_intact(self):
        build(self.root)
        before = (self.root / '_site/content.json').read_bytes()
        self.photo.unlink()
        with self.assertRaises(ValueError):
            build(self.root)
        self.assertEqual((self.root / '_site/content.json').read_bytes(), before)
        self.assertIn('LEGAL TEXT MUST STAY', (self.root / 'sample-terms.html').read_text())

    def test_build_directories_cannot_target_source_or_escape(self):
        for name in ('assets', '_local-editor', '../outside', '.'):
            with self.assertRaises(ValueError):
                managed_directory(self.root, name)


class GitTimestampTests(unittest.TestCase):
    def test_git_history_not_checkout_mtime_determines_latest_format(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            def git(*args, env=None):
                return subprocess.run(['git', *args], cwd=root, check=True,
                                      capture_output=True, env=env)
            git('init')
            git('config', 'user.email', 'test@example.invalid')
            git('config', 'user.name', 'Build Test')
            for name, date in [('photo.jpg', '2020-01-01T00:00:00Z'), ('photo.png', '2021-01-01T00:00:00Z')]:
                (root / name).write_bytes(b'test')
                git('add', name)
                environment = dict(os.environ, GIT_AUTHOR_DATE=date, GIT_COMMITTER_DATE=date)
                git('commit', '-m', 'image', env=environment)
            self.assertGreater(last_git_timestamp(root, 'photo.png'), last_git_timestamp(root, 'photo.jpg'))


if __name__ == '__main__':
    unittest.main()

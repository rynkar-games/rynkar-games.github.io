import hashlib
import os
from pathlib import Path
import tempfile
import unittest
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from PIL import Image
from optimize_images import prepare


class ImagePreparationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / 'assets').mkdir()

    def tearDown(self):
        self.temp.cleanup()

    def document(self, source):
        return {'siteSettings': {'logoImage': source}, 'hero': {'backgroundImage': source},
                'games': [{'image': source, 'screenshots': [source]}]}

    def make(self, name, mode='RGB', size=(800, 1200), color=None, **kwargs):
        path = self.root / 'assets' / name
        Image.new(mode, size, color or ('#458738' if mode == 'RGB' else (40, 90, 120, 0))).save(path, **kwargs)
        return path

    def test_formats_and_original_preservation(self):
        for filename in ('photo.jpg', 'photo.png', 'photo.tiff'):
            with self.subTest(filename=filename):
                source = self.make(filename)
                before = hashlib.sha256(source.read_bytes()).digest()
                result = prepare(self.root, self.document('assets/' + filename))
                entry = result['images']['assets/' + filename]
                with Image.open(self.root / entry['src']) as rendered:
                    self.assertEqual(rendered.format, 'WEBP')
                    self.assertEqual(rendered.size, (800, 1200))
                self.assertTrue(entry['preview'].startswith('data:image/webp;base64,'))
                self.assertIn(320, [v['width'] for v in entry['variants']])
                self.assertEqual(before, hashlib.sha256(source.read_bytes()).digest())
                source.unlink()

    def test_newest_extension_cache_and_cache_busting(self):
        old = self.make('shot.jpg')
        latest = self.make('shot.png', color='#3b7ca1')
        os.utime(old, (100, 100)); os.utime(latest, (200, 200))
        result = prepare(self.root, self.document('assets/shot.jpg'))
        self.assertEqual(result['data']['games'][0]['screenshots'], ['assets/shot.png'])
        entry = result['images']['assets/shot.jpg']
        timestamp = (self.root / entry['src']).stat().st_mtime_ns
        cached = prepare(self.root, result['data'])
        self.assertEqual(cached['stats']['cacheHits'], 1)
        self.assertEqual(timestamp, (self.root / entry['src']).stat().st_mtime_ns)
        Image.new('RGB', (800, 1200), '#901288').save(latest)
        updated = prepare(self.root, result['data'])
        self.assertNotEqual(entry['src'], updated['images']['assets/shot.png']['src'])

    def test_tiff_extension_recovery_and_alpha(self):
        self.make('transparent.TIFF', mode='RGBA')
        result = prepare(self.root, self.document('assets/transparent.jpg'))
        self.assertEqual(result['data']['siteSettings']['logoImage'], 'assets/transparent.jpg')
        with Image.open(self.root / result['images']['assets/transparent.jpg']['src']) as output:
            self.assertEqual(output.mode, 'RGBA')
            self.assertEqual(output.getchannel('A').getextrema(), (0, 0))

    def test_exif_orientation_and_size_limit(self):
        exif = Image.Exif(); exif[274] = 6
        self.make('rotated.jpg', size=(3000, 1500), exif=exif)
        entry = prepare(self.root, self.document('assets/rotated.jpg'))['images']['assets/rotated.jpg']
        self.assertEqual((entry['width'], entry['height']), (1280, 2560))

    def test_errors_preserve_manifest(self):
        self.make('valid.png')
        prepare(self.root, self.document('assets/valid.png'))
        manifest = self.root / 'assets/optimized/manifest.json'
        previous = manifest.read_bytes()
        for bad in ('assets/missing.tif', 'assets/../../escape.png'):
            with self.subTest(bad=bad):
                broken = self.document('assets/valid.png')
                broken['games'][0]['image'] = bad
                with self.assertRaises(ValueError):
                    prepare(self.root, broken)
                self.assertEqual(manifest.read_bytes(), previous)

    def test_studio_logo_stays_original_and_leaves_old_manifest(self):
        logo = self.make('logo.png')
        self.make('photo.jpg')
        before = logo.read_bytes()
        prepare(self.root, self.document('assets/logo.png'))
        document = self.document('assets/photo.jpg')
        document['siteSettings']['logoImage'] = 'assets/logo.png'
        result = prepare(self.root, document)
        self.assertNotIn('assets/logo.png', result['images'])
        self.assertEqual(result['data']['siteSettings']['logoImage'], 'assets/logo.png')
        self.assertEqual(logo.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()

"""Prepare referenced local artwork without modifying the original image files."""
from __future__ import annotations

import argparse
import base64
import copy
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
from datetime import datetime

from PIL import Image, ImageCms, ImageOps, features

EXTENSIONS = {'.png', '.jpg', '.jpeg', '.tif', '.tiff', '.webp', '.bmp'}
VERSION = 'rynkar-webp-v1-q84-edge2560'


def write_atomic(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=path.name + '.', suffix='.tmp')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as stream:
            stream.write(text)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def resolve_source(root: Path, reference: str):
    if not reference or re.match(r'^https?://', reference, re.I):
        return None
    relative = reference.replace('\\', '/').removeprefix('./')
    if not relative.startswith('assets/'):
        raise ValueError(f'Image must be inside assets/: {reference}')
    requested = (root / relative).resolve()
    assets = (root / 'assets').resolve()
    if not requested.is_relative_to(assets) or requested.is_relative_to(assets / 'optimized'):
        raise ValueError(f'Invalid original image path: {reference}')
    if requested.suffix.lower() not in EXTENSIONS:
        if requested.is_file():
            return None  # Existing SVGs, for example, remain native.
        raise ValueError(f'Image not found: {reference}')
    if not requested.parent.is_dir():
        raise ValueError(f'Image not found: {reference}')
    candidates = [p for p in requested.parent.iterdir()
                  if p.is_file() and p.stem.casefold() == requested.stem.casefold()
                  and p.suffix.lower() in EXTENSIONS and p.resolve().is_relative_to(assets)]
    if not candidates:
        raise ValueError(f'Image not found: {reference}')
    # A newly supplied PNG/JPG/TIFF replaces an older file with the same stem.
    return max(candidates, key=lambda p: (p.stat().st_mtime_ns, p == requested))


def open_srgb(path: Path):
    with Image.open(path) as original:
        original.seek(0)  # First page of a multipage TIFF.
        image = ImageOps.exif_transpose(original).copy()
        profile = original.info.get('icc_profile')
    has_alpha = image.mode in ('RGBA', 'LA') or 'transparency' in image.info
    if profile:
        try:
            image = ImageCms.profileToProfile(
                image, ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                ImageCms.createProfile('sRGB'), outputMode='RGBA' if has_alpha else 'RGB')
        except (OSError, ValueError, ImageCms.PyCMSError):
            image = image.convert('RGBA' if has_alpha else 'RGB')
    else:
        image = image.convert('RGBA' if has_alpha else 'RGB')
    image.thumbnail((2560, 2560), Image.Resampling.LANCZOS)
    return image


def webp(image: Image.Image, target: Path, quality=84):
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(target.name + '.tmp')
    try:
        image.save(temp, format='WEBP', quality=quality, method=6, alpha_quality=95)
        os.replace(temp, target)
    finally:
        temp.unlink(missing_ok=True)


def prepare(root: Path, document: dict):
    if not features.check('webp'):
        raise RuntimeError('This Pillow installation does not support WebP.')
    data = copy.deepcopy(document)
    output = root / 'assets' / 'optimized'
    manifest_path = output / 'manifest.json'
    try:
        previous = json.loads(manifest_path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        previous = {}
    cache = previous.get('images', {})
    images, processed, generated = {}, {}, set()
    stats = dict(images=0, originalBytes=0, fullBytes=0, displayBytes=0, cacheHits=0)
    # Keep the studio logo in its original format and colors.
    fields = [(data['hero'], 'backgroundImage')]
    for game in data['games']:
        fields.append((game, 'image'))
        if game.get('icon'):
            fields.append((game, 'icon'))
        fields.extend((game['screenshots'], index) for index in range(len(game['screenshots'])))
    for owner, key in fields:
        reference = owner[key]
        source = resolve_source(root, reference)
        if source is None:
            continue
        relative = source.relative_to(root).as_posix()
        owner[key] = relative
        if relative in processed:
            entry = processed[relative]
        else:
            digest = hashlib.sha256(source.read_bytes() + VERSION.encode()).hexdigest()[:20]
            entry = cache.get(relative)
            valid = bool(entry and entry.get('digest') == digest and entry.get('preview'))
            if valid:
                paths = [entry['src']] + [v['src'] for v in entry['variants']]
                valid = all((root / p).resolve().is_relative_to(output.resolve())
                            and (root / p).is_file() for p in paths)
            if valid:
                stats['cacheHits'] += 1
            else:
                image = open_srgb(source)
                width, height = image.size
                stem = re.sub(r'[^a-zA-Z0-9_-]', '-', source.stem)[:64] or 'image'
                prefix = f'{stem}-{digest}'
                full = output / f'{prefix}-full.webp'
                webp(image, full)
                variants = []
                for size in (320, 640, 960):
                    if size >= width or (size == 960 and width < 1200):
                        continue
                    scaled = image.resize((size, max(1, round(height * size / width))), Image.Resampling.LANCZOS)
                    target = output / f'{prefix}-{size}.webp'
                    webp(scaled, target, quality=82)
                    variants.append(dict(src=target.relative_to(root).as_posix(), width=size))
                variants.append(dict(src=full.relative_to(root).as_posix(), width=width))
                tiny = image.copy()
                tiny.thumbnail((24, 24), Image.Resampling.LANCZOS)
                buffer = io.BytesIO()
                tiny.save(buffer, format='WEBP', quality=35, method=6)
                entry = dict(source=relative, digest=digest, src=full.relative_to(root).as_posix(),
                             width=width, height=height, variants=variants,
                             preview='data:image/webp;base64,' + base64.b64encode(buffer.getvalue()).decode())
            processed[relative] = entry
            stats['images'] += 1
            stats['originalBytes'] += source.stat().st_size
            stats['fullBytes'] += (root / entry['src']).stat().st_size
            display = next((v for v in entry['variants'] if v['width'] >= 640), entry['variants'][-1])
            stats['displayBytes'] += (root / display['src']).stat().st_size
        images[reference] = entry
        images[relative] = entry
        generated.add(entry['src'])
        generated.update(v['src'] for v in entry['variants'])
    manifest = dict(version=1, images=images)
    # Preserve old aliases for current content.json while a draft is being edited.
    for alias, old in cache.items():
        if alias not in images and old.get('source') in processed:
            manifest['images'][alias] = processed[old['source']]
    write_atomic(manifest_path, json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    generated.add('assets/optimized/manifest.json')
    return dict(data=data, stats=stats, files=sorted(generated), images=manifest['images'])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--project-root', required=True, type=Path)
    parser.add_argument('--input', type=Path)
    parser.add_argument('--report', required=True, type=Path)
    parser.add_argument('--write-content', action='store_true')
    parser.add_argument('--backup-dir', type=Path)
    args = parser.parse_args()
    root = args.project_root.resolve()
    content = root / 'content.json'
    document = json.loads((args.input or content).read_text(encoding='utf-8-sig'))
    result = prepare(root, document)
    if args.write_content:
        backup = args.backup_dir or Path(__file__).parent / 'backups'
        backup.mkdir(parents=True, exist_ok=True)
        shutil.copy2(content, backup / ('content-images-' + datetime.now().strftime('%Y%m%d-%H%M%S-%f') + '.json'))
        write_atomic(content, json.dumps(result['data'], ensure_ascii=False, indent=2) + '\n')
    write_atomic(args.report, json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(result['stats']))


if __name__ == '__main__':
    main()

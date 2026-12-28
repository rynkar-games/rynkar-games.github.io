"""Build only public website files; image outputs are generated, never committed."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

from optimize_images import EXTENSIONS, prepare, write_atomic

ASSET_TYPES = EXTENSIONS | {'.svg', '.ico', '.avif', '.gif', '.mp4', '.webm',
                            '.ogg', '.woff2', '.woff', '.ttf', '.otf', '.css', '.js', '.json', '.txt'}
REQUIRED = ('index.html', 'content.json', 'app-ads.txt', '.well-known/assetlinks.json')


def managed_directory(root: Path, name: str):
    path = root / name
    if path.is_symlink() or path.resolve().parent != root or name not in ('_site', '.image-cache'):
        raise ValueError(f'Unsafe build directory: {path}')
    return path


def copy_regular(source: Path, destination: Path):
    if source.is_symlink() or not source.is_file():
        raise ValueError(f'Only regular files can be published: {source}')
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)


def last_git_timestamp(root: Path, relative: str):
    result = subprocess.run(['git', 'log', '-1', '--format=%ct', '--', relative],
                            cwd=root, check=True, capture_output=True, text=True)
    value = result.stdout.strip()
    return int(value) if value.isdigit() else None


def stage_source(root: Path, stage: Path, restore_git_times: bool):
    for required in REQUIRED:
        if not (root / required).is_file():
            raise ValueError(f'Required public file is missing: {required}')
    for source in root.glob('*.html'):
        if not source.name.startswith('.'):
            copy_regular(source, stage / source.name)
    for name in ('content.json', 'app-ads.txt', 'CNAME', 'robots.txt', 'sitemap.xml', 'site.webmanifest', 'favicon.ico'):
        if (root / name).exists():
            copy_regular(root / name, stage / name)
    copy_regular(root / '.well-known/assetlinks.json', stage / '.well-known/assetlinks.json')
    assets = root / 'assets'
    if assets.is_symlink():
        raise ValueError('The assets directory must not be a symbolic link.')
    for source in assets.rglob('*'):
        relative = source.relative_to(assets)
        if relative.parts[0] == 'optimized' or any(part.startswith('.') for part in relative.parts):
            continue
        if source.is_symlink():
            raise ValueError(f'Asset symbolic links are not supported: {relative}')
        if not source.is_file() or source.suffix.lower() not in ASSET_TYPES:
            continue
        target = stage / 'assets' / relative
        copy_regular(source, target)
        if restore_git_times and source.suffix.lower() in EXTENSIONS:
            timestamp = last_git_timestamp(root, source.relative_to(root).as_posix())
            if timestamp is not None:
                os.utime(target, (timestamp, timestamp))


def validate_site(root: Path, stage: Path, document: dict, result: dict):
    for name in REQUIRED:
        if not (stage / name).is_file():
            raise ValueError(f'Output is missing: {name}')
    for name in ('app-ads.txt', '.well-known/assetlinks.json'):
        if (root / name).read_bytes() != (stage / name).read_bytes():
            raise ValueError(f'Protected public file changed: {name}')
    for game in document['games']:
        if game.get('terms') and not (stage / f"{game['slug']}-terms.html").is_file():
            raise ValueError(f"Terms page is missing for {game['slug']}")
        privacy = game.get('links', {}).get('privacyPolicy', '')
        if privacy and not privacy.startswith(('https://', 'http://')):
            target = (stage / privacy).resolve()
            if not target.is_relative_to(stage) or not target.is_file():
                raise ValueError(f'Privacy page is missing: {privacy}')
    for source in root.glob('*-terms.html'):
        if source.read_bytes() != (stage / source.name).read_bytes():
            raise ValueError(f'Legal document changed: {source.name}')
    for source in root.glob('*-privacy.html'):
        if source.read_bytes() != (stage / source.name).read_bytes():
            raise ValueError(f'Privacy document changed: {source.name}')
    for name in result['files']:
        path = (stage / name).resolve()
        if not path.is_relative_to(stage / 'assets/optimized') or not path.is_file():
            raise ValueError(f'Invalid image output: {name}')


def image_report(stats: dict):
    before, after = stats['originalBytes'], stats['fullBytes']
    reduction = 100 * (1 - after / max(1, before))
    return ('## Website image preparation\n\n'
            f"- Referenced images: {stats['images']}\n"
            f"- Original files: {before / 1_000_000:.2f} MB\n"
            f"- Full-size WebP: {after / 1_000_000:.2f} MB\n"
            f'- Reduction: {reduction:.1f}%\n'
            f"- Reused images: {stats['cacheHits']}\n\n"
            'Original assets, legal pages, app-ads.txt and Android asset links are preserved.\n')


def build(root: Path, restore_git_times=False, archive: Path | None = None):
    root = root.resolve()
    output, cache = managed_directory(root, '_site'), managed_directory(root, '.image-cache')
    with tempfile.TemporaryDirectory(prefix='.site-build-', dir=root) as temp:
        stage = Path(temp).resolve()
        stage_source(root, stage, restore_git_times)
        if cache.exists():
            # Ignore cache links instead of ever copying files from outside this checkout.
            for source in cache.iterdir():
                if not source.is_symlink() and source.is_file() and source.suffix in ('.webp', '.json'):
                    copy_regular(source, stage / 'assets/optimized' / source.name)
        document = json.loads((stage / 'content.json').read_text(encoding='utf-8-sig'))
        result = prepare(stage, document)
        write_atomic(stage / 'content.json', json.dumps(result['data'], ensure_ascii=False, indent=2) + '\n')
        keep = {Path(name).name for name in result['files']}
        for old in (stage / 'assets/optimized').iterdir():
            if old.name not in keep:
                old.unlink()
        write_atomic(stage / '.nojekyll', '')
        validate_site(root, stage, result['data'], result)
        # TemporaryDirectory/mkstemp use 0700/0600 on Linux. Public Pages
        # output must be readable/traversable by the server after extraction.
        stage.chmod(0o755)
        for path in stage.rglob('*'):
            path.chmod(0o755 if path.is_dir() else 0o644)
        if output.exists():
            shutil.rmtree(output)  # Checked, fixed checkout-local directory above.
        shutil.move(str(stage), str(output))
    cache.mkdir(exist_ok=True)
    for old in cache.iterdir():
        if old.is_symlink() or (old.is_file() and old.name not in keep):
            old.unlink()
    for name in result['files']:
        copy_regular(output / name, cache / Path(name).name)
    write_atomic(root / '_site-build-report.md', image_report(result['stats']))
    if archive is not None:
        archive = archive.resolve()
        if archive.is_relative_to(output):
            raise ValueError('The deployment archive must be outside the built site.')
        archive.parent.mkdir(parents=True, exist_ok=True)
        # Pages validates the literal './' prefix, even though ordinary tar
        # extractors also accept unprefixed paths. Match GNU tar's format too.
        with tarfile.open(archive, 'w', format=tarfile.GNU_FORMAT) as package:
            for source in sorted(output.rglob('*')):
                if source.is_symlink():
                    raise ValueError('Deployment archives cannot contain symbolic links.')
                if source.is_file():
                    info = package.gettarinfo(source, arcname='./' + source.relative_to(output).as_posix())
                    info.mode = 0o644
                    with source.open('rb') as stream:
                        package.addfile(info, stream)
    return result['stats']


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--project-root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--restore-git-times', action='store_true')
    parser.add_argument('--archive', type=Path)
    args = parser.parse_args()
    print(json.dumps(build(args.project_root, args.restore_git_times, args.archive)))


if __name__ == '__main__':
    main()

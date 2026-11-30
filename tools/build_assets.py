#!/usr/bin/env python3
"""Regenerate assets/js from assets/.

For every file in assets/ (except assets/js and assets/maps.json) writes
assets/js/<name>.js  ->  window.ASSETS["<name>"] = "<base64>";
plus assets/js/manifest.js with file sizes and the per-map asset lists from maps.json.

Run from anywhere:  python3 tools/build_assets.py
"""
import base64, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'assets')
OUT = os.path.join(ASSETS, 'js')
SKIP = {'js', 'maps.json', '.DS_Store'}


def asset_files():
    """Asset names are paths relative to assets/, with forward slashes."""
    for dirpath, dirnames, filenames in os.walk(ASSETS):
        rel_dir = os.path.relpath(dirpath, ASSETS)
        if rel_dir.split(os.sep)[0] in SKIP:
            continue
        for f in sorted(filenames):
            if f in SKIP or f.startswith('.'):
                continue
            rel = os.path.normpath(os.path.join(rel_dir, f)).replace(os.sep, '/')
            yield rel, os.path.join(dirpath, f)


def main():
    os.makedirs(OUT, exist_ok=True)
    cfg = json.load(open(os.path.join(ASSETS, 'maps.json')))
    maps, core = cfg['maps'], cfg.get('core', [])
    files, written = {}, set()
    for name, path in asset_files():
        data = open(path, 'rb').read()
        b64 = base64.b64encode(data).decode('ascii')
        js_name = name + '.js'
        js_path = os.path.join(OUT, js_name)
        os.makedirs(os.path.dirname(js_path), exist_ok=True)
        with open(js_path, 'w') as fh:
            fh.write('window.ASSETS=window.ASSETS||{};window.ASSETS[%s]="%s";\n' % (json.dumps(name), b64))
        files[name] = {'size': len(data), 'b64': len(b64)}
        written.add(os.path.normpath(js_path))
    # drop stale generated files
    for dirpath, _, filenames in os.walk(OUT):
        for f in filenames:
            p = os.path.normpath(os.path.join(dirpath, f))
            if f != 'manifest.js' and p not in written:
                os.remove(p)
    for mid, m in list(maps.items()) + [('core', {'assets': core})]:
        missing = [a for a in m.get('assets', []) if a not in files]
        if missing:
            sys.exit('map %s references missing assets: %s' % (mid, missing))
    manifest = {'files': files, 'maps': maps, 'core': core}
    with open(os.path.join(OUT, 'manifest.js'), 'w') as fh:
        fh.write('window.ASSET_MANIFEST=%s;\n' % json.dumps(manifest, separators=(',', ':')))
    total = sum(f['size'] for f in files.values())
    print('assets: %d files, %.1f KB raw -> assets/js' % (len(files), total / 1024))
    return manifest


if __name__ == '__main__':
    main()

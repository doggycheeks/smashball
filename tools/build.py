#!/usr/bin/env python3
"""Build everything.

  python3 tools/build.py            # assets/js + dist/pickleball.html + dist/pickleball-project.zip
  python3 tools/build.py --vendor   # also re-bundle three.js with esbuild (needs esbuild + node_modules/three)
  python3 tools/build.py --site     # only the website (Render): dist/site = index.html + src/ + assets/js/

Outputs (dist/):
  pickleball.html          single self-contained file: all code, libraries, CSS and assets inline
  pickleball-project.zip   index.html + src/ + assets/ + blender/ + tools/ + supabase/ (double-click index.html)
"""
import os, re, subprocess, sys, zipfile, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import build_assets  # noqa: E402


def bundle_vendor():
    esbuild = shutil.which('esbuild') or os.environ.get('ESBUILD')
    if not esbuild:
        sys.exit('esbuild not found (set ESBUILD=/path/to/esbuild)')
    subprocess.check_call([esbuild, os.path.join(ROOT, 'tools', 'vendor-entry.js'), '--bundle', '--minify',
                           '--format=iife', '--legal-comments=none',
                           # DRACOLoader computes default decoder URLs from import.meta.url; the game
                           # supplies decoders itself (embedded), so give it a harmless base.
                           '--define:import.meta.url="file:///vendor/"',
                           '--banner:js=/* three.js r187 + GLTFLoader, DRACOLoader, MeshoptDecoder, SkeletonUtils, RoomEnvironment | MIT License | https://threejs.org */',
                           '--outfile=' + os.path.join(ROOT, 'src', 'vendor', 'three.bundle.js')], cwd=ROOT)


def single_file(manifest):
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()

    def inline(m):
        src = m.group(1)
        code = open(os.path.join(ROOT, src), encoding='utf-8').read()
        code = code.replace('</script', '<\\/script')
        return '<script>/* %s */\n%s\n</script>' % (src, code)
    html = re.sub(r'<script src="([^"]+)"></script>', inline, html)
    blocks = []
    for name in manifest['files']:
        js = open(os.path.join(ROOT, 'assets', 'js', name + '.js')).read()
        b64 = js.split('="', 1)[1].rsplit('";', 1)[0]
        blocks.append('<script type="application/octet-stream" id="asset:%s">%s</script>' % (name, b64))
    html = html.replace('</body>', '\n'.join(blocks) + ('\n' if blocks else '') + '</body>')
    out = os.path.join(DIST, 'pickleball.html')
    open(out, 'w', encoding='utf-8').write(html)
    return out


def make_site():
    """The game as a website (Render static site, see render.yaml): the project layout, so a visitor only downloads
    the shared models plus the one map being played (assets/js/<file>.js are loaded per map), and the browser caches
    them between visits. The single 32 MB file would be downloaded whole on every visit."""
    out = os.path.join(DIST, 'site')
    if os.path.isdir(out):
        shutil.rmtree(out)
    os.makedirs(out)
    shutil.copy(os.path.join(ROOT, 'index.html'), out)
    for d in ('src', os.path.join('assets', 'js')):
        shutil.copytree(os.path.join(ROOT, d), os.path.join(out, d), ignore=shutil.ignore_patterns('.DS_Store', '__pycache__'))
    size = sum(os.path.getsize(os.path.join(dp, f)) for dp, dn, fs in os.walk(out) for f in fs)
    print('%-28s %8.1f KB' % ('site/ (website)', size / 1024))
    return out


def make_zip():
    out = os.path.join(DIST, 'pickleball-project.zip')
    include = ['index.html', 'README.md', 'CLAUDE.md', 'render.yaml', 'changes', 'server', 'src', 'assets', 'blender', 'tools', 'supabase']
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for item in include:
            p = os.path.join(ROOT, item)
            if os.path.isfile(p):
                z.write(p, 'pickleball-project/' + item)
                continue
            for dirpath, dirnames, filenames in os.walk(p):
                dirnames[:] = [d for d in dirnames if d not in ('__pycache__', 'node_modules', 'previews')]
                for f in sorted(filenames):
                    if f == '.DS_Store' or f.endswith('.blend1'):
                        continue
                    fp = os.path.join(dirpath, f)
                    z.write(fp, 'pickleball-project/' + os.path.relpath(fp, ROOT))
    return out


def main():
    os.makedirs(DIST, exist_ok=True)
    if '--vendor' in sys.argv:
        bundle_vendor()
    manifest = build_assets.main()
    if '--site' in sys.argv:
        make_site()
        return
    for p in (single_file(manifest), make_zip()):
        print('%-28s %8.1f KB' % (os.path.basename(p), os.path.getsize(p) / 1024))


if __name__ == '__main__':
    main()

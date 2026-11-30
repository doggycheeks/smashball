"""Photoreal skies (v0.8): convert Poly Haven HDRIs (CC0, polyhaven.com) into the game's two sky files.

  assets/hdri/sky_<id>.hdr      512 x 256 RGBE   -> image-based lighting (PMREM); the sun is clamped so the
                                                    game's own directional light stays the key light
  assets/hdri/sky_<id>_bg.webp  3072 x 1536 sRGB -> the visible background (sharp clouds, small file)

Each sky is rotated so its sun sits where the map's shadow-casting light comes from, and its brightness is
matched (median of the upper hemisphere) to the sky it replaces, so the per-map lighting tuning still holds.
Run (downloaded .hdr files in a folder given by PB_SKY_SRC):
  PB_SKY_SRC=/path/to/hdris Blender --background --factory-startup --python blender/import_skies.py
Prints the background scale per map (BG_SCALE) for src/render/maps.js.
"""
import bpy, os, math, json
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
HDRI = os.path.join(os.path.dirname(HERE), 'assets', 'hdri')
SRC = os.environ.get('PB_SKY_SRC', '')
# map -> (Poly Haven id, sun direction used by the game's light (three.js x, y, z) or None for night)
SKIES = {
    'park':    ('kloofendal_48d_partly_cloudy_puresky', (0.6, 1.1, 0.5)),
    'beach':   ('qwantani_sunset_puresky', (1, 0.34, -0.15)),
    'rooftop': ('industrial_sunset_02_puresky', (-0.85, 0.32, 0.45)),
    'stadium': ('kloppenheim_02_puresky', None),
}
LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)


def load(path):
    img = bpy.data.images.load(path)
    W, H = img.size
    px = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(H, W, 4)[..., :3].copy()          # rows bottom -> top (Blender order)


def upper(px):
    H = px.shape[0]
    return px[H // 2 + H // 64:]                         # above the horizon (skip a thin band)


def save(px, path, W, H, fmt, quality=86):
    img = bpy.data.images.new('tmp', px.shape[1], px.shape[0], alpha=False, float_buffer=(fmt == 'HDR'))
    if fmt != 'HDR':
        img.colorspace_settings.name = 'sRGB'
    rgba = np.concatenate([px, np.ones(px.shape[:2] + (1,), np.float32)], axis=2)
    img.pixels.foreach_set(rgba.ravel())
    img.scale(W, H)
    img.filepath_raw = path; img.file_format = fmt
    if fmt == 'WEBP':
        try: img.save(quality=quality)
        except TypeError: img.save()
    else:
        img.save()
    bpy.data.images.remove(img)
    print('  wrote', os.path.basename(path), os.path.getsize(path) // 1024, 'KB')


out = {}
for mid, (pid, sun) in SKIES.items():
    src = os.path.join(SRC, pid + '.hdr')
    if not os.path.exists(src):
        print('skip', mid, '(missing', src, ')'); continue
    old = load(os.path.join(HDRI, 'sky_%s.hdr' % mid))
    new = load(src)
    H, W = new.shape[:2]
    lum = new @ LUM
    # 1. rotate so the sun's azimuth matches the game's light (three.js equirect: u = atan2(z, x) / 2pi + 0.5)
    if sun is not None:
        up = lum[H // 2:]
        r, c = np.unravel_index(np.argmax(up), up.shape)
        u_sun = (c + 0.5) / W
        u_tgt = math.atan2(sun[2], sun[0]) / (2 * math.pi) + 0.5
        shift = int(round((u_tgt - u_sun) * W))
        new = np.roll(new, shift, axis=1); lum = np.roll(lum, shift, axis=1)
        elev = ((H // 2 + r + 0.5) / H - 0.5) * 180
        print(mid, pid, 'sun elevation %.1f deg, rotated %d px' % (elev, shift))
    # 2. match brightness to the old sky (median of the upper hemisphere)
    s = float(np.median(upper(old) @ LUM) / max(1e-6, np.median(upper(new) @ LUM)))
    new *= s; lum *= s
    # 3. lighting copy: clamp the sun disc (the game has its own sun light), 512 x 256 HDR
    cap = float(np.percentile(lum, 99.7)) * 4
    k = np.minimum(1.0, cap / np.maximum(lum, 1e-6))[..., None]
    save(new * k, os.path.join(HDRI, 'sky_%s.hdr' % mid), 512, 256, 'HDR')
    # 4. background copy: scale so the bright clouds sit just under white, sRGB-encode, 3072 x 1536 WebP
    kb = 1.0 / max(1e-6, float(np.percentile(upper(new) @ LUM, 99.6)))
    v = np.clip(new * kb, 0, 1)
    v = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - 0.055).astype(np.float32)
    save(v, os.path.join(HDRI, 'sky_%s_bg.webp' % mid), 3072, 1536, 'WEBP')
    # horizon colour (for the fog), in display terms
    band = v[H // 2 + H // 90: H // 2 + H // 30].reshape(-1, 3).mean(0)
    out[mid] = {'bgScale': round(1.0 / kb, 4), 'horizon': '#%02x%02x%02x' % tuple(int(x * 255) for x in band), 'match': round(s, 4)}
print('BG_SCALE', json.dumps(out))

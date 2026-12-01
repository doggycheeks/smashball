"""Bucket hat and baseball cap geometry (v2.2.1), pure numpy so it runs inside Blender AND in tools/patch_athlete_glb.py.

A real bucket hat: a soft, slightly domed top, tapered sides that flare out to the band, and a short brim that slopes
down all the way round, attached right at the band (the old shell + separate brim ring left a ~3 cm hole between them).
Built as one closed lathe profile on an elliptical cross-section that follows the head (+ hair) at band height:
outer crown -> brim top -> brim edge -> brim underside -> inner lining, so it's watertight and the brim has thickness.

Coordinates are glTF / three.js (Y up, the athlete faces -Z, metres). `to_blender()` converts (Blender is Z up:
Blender (x, y, z) = three (x, -z, y)).
"""
import math
import numpy as np

# Head + hair at band height, measured on athlete.glb (v2.1): x +-0.088, z -0.100 .. +0.105 at y 1.70.
BAND = dict(ax=0.103, az=0.116, cx=0.0, cz=0.003, y0=1.705)   # band just above the brows, clear of the sunglasses

# Profile: (s, dy, cloth) - s scales the band ellipse, dy is height above the band, cloth = the brim's leash (m) for
# the cloth sim (0 = rigid on the head). Order: top centre -> sides -> brim top -> edge -> underside -> lining.
PROFILE = [
    (0.00, 0.096, 0.0), (0.30, 0.0955, 0.0), (0.55, 0.093, 0.0), (0.72, 0.089, 0.0), (0.83, 0.082, 0.0),
    (0.89, 0.072, 0.0), (0.925, 0.056, 0.0), (0.955, 0.037, 0.0), (0.98, 0.018, 0.0), (1.00, 0.002, 0.0),
    # brim top (slopes down ~30 deg, a little flatter at the root)
    (1.04, -0.001, 0.001), (1.15, -0.008, 0.004), (1.27, -0.017, 0.008), (1.38, -0.026, 0.011), (1.47, -0.033, 0.014),
    # rounded edge
    (1.495, -0.0355, 0.015), (1.495, -0.0405, 0.015),
    # underside back to the band
    (1.47, -0.039, 0.014), (1.38, -0.032, 0.011), (1.27, -0.023, 0.008), (1.15, -0.014, 0.004), (1.04, -0.007, 0.001),
    (1.00, -0.005, 0.0),
    # inner lining a little way up inside the crown (seen from below)
    (0.985, 0.012, 0.0), (0.975, 0.030, 0.0),
]


def bucket_hat(nu=64, band=None):
    """Returns verts (N,3) glTF coords, tris (M,3), uvs (N,2), normals (N,3), cloth (N,)."""
    b = dict(BAND, **(band or {}))
    prof = np.array([(s, dy) for s, dy, _ in PROFILE]); cl = np.array([c for _, _, c in PROFILE])
    nv = len(prof)
    th = np.linspace(0, 2 * math.pi, nu + 1)                     # seam column duplicated for the UVs
    cos, sin = np.cos(th), np.sin(th)
    # rings: x = cx + s*ax*sin, z = cz - s*az*cos (theta 0 = front, -Z)
    X = b['cx'] + prof[:, 0:1] * b['ax'] * sin[None, :]
    Z = b['cz'] - prof[:, 0:1] * b['az'] * cos[None, :]
    Y = np.repeat(b['y0'] + prof[:, 1:2], nu + 1, axis=1)
    P = np.stack([X, Y, Z], axis=-1)                              # (nv, nu+1, 3)
    # normals: around x along-profile tangents (central differences; around wraps across the seam)
    dth = np.roll(P[:, :-1], -1, axis=1) - np.roll(P[:, :-1], 1, axis=1)
    dth = np.concatenate([dth, dth[:, :1]], axis=1)
    dpr = np.empty_like(P); dpr[1:-1] = P[2:] - P[:-2]; dpr[0] = P[1] - P[0]; dpr[-1] = P[-1] - P[-2]
    N = np.cross(dpr, dth)
    ln = np.linalg.norm(N, axis=-1, keepdims=True)
    N = np.where(ln > 1e-9, N / np.maximum(ln, 1e-12), np.array([0.0, 1.0, 0.0]))
    N[0] = (0.0, 1.0, 0.0)                                        # top centre (degenerate ring)
    # make the outer crown point outward (the rest follows from the profile's direction)
    if np.dot(N[4, 0], P[4, 0] - np.array([b['cx'], b['y0'], b['cz']])) < 0:
        N = -N
    # UVs: arc length in metres x 9 (the twill texture's repeat)
    circ = (b['ax'] + b['az']) / 2 * prof[:, 0:1] * th[None, :]
    seg = np.r_[0, np.cumsum(np.hypot(np.diff(prof[:, 0]) * (b['ax'] + b['az']) / 2, np.diff(prof[:, 1])))]
    U = circ * 9; V = np.repeat(seg[:, None], nu + 1, axis=1) * 9
    verts = P.reshape(-1, 3); normals = N.reshape(-1, 3); uvs = np.stack([U, V], -1).reshape(-1, 2)
    cloth = np.repeat(cl[:, None], nu + 1, axis=1).reshape(-1)
    tris = []
    W = nu + 1
    for j in range(nv - 1):
        for i in range(nu):
            a, bb, c, d = j * W + i, j * W + i + 1, (j + 1) * W + i + 1, (j + 1) * W + i
            if j > 0: tris.append((a, d, bb))                      # (row 0 is the pole: one triangle per quad)
            tris.append((bb, d, c))
    tris = np.array(tris, dtype=np.int64)
    # wind every triangle to agree with its vertex normals
    tn = np.cross(verts[tris[:, 1]] - verts[tris[:, 0]], verts[tris[:, 2]] - verts[tris[:, 0]])
    flip = np.einsum('ij,ij->i', tn, normals[tris].mean(1)) < 0
    tris[flip] = tris[flip][:, [0, 2, 1]]
    return verts, tris, uvs, normals, cloth


def _grid_normals(P, closed_around):
    """Vertex normals for a (rows, cols, 3) grid from central differences (cols wrap if closed_around)."""
    if closed_around:
        dth = np.roll(P[:, :-1], -1, axis=1) - np.roll(P[:, :-1], 1, axis=1); dth = np.concatenate([dth, dth[:, :1]], axis=1)
    else:
        dth = np.empty_like(P); dth[:, 1:-1] = P[:, 2:] - P[:, :-2]; dth[:, 0] = P[:, 1] - P[:, 0]; dth[:, -1] = P[:, -1] - P[:, -2]
    dpr = np.empty_like(P); dpr[1:-1] = P[2:] - P[:-2]; dpr[0] = P[1] - P[0]; dpr[-1] = P[-1] - P[-2]
    N = np.cross(dpr, dth); ln = np.linalg.norm(N, axis=-1, keepdims=True)
    return np.where(ln > 1e-9, N / np.maximum(ln, 1e-12), np.array([0.0, 1.0, 0.0]))


def _grid_tris(rows, cols, pole_first=False):
    t = []
    for j in range(rows - 1):
        for i in range(cols - 1):
            a, b, c, d = j * cols + i, j * cols + i + 1, (j + 1) * cols + i + 1, (j + 1) * cols + i
            if not (pole_first and j == 0): t.append((a, d, b))
            t.append((b, d, c))
    return np.array(t, dtype=np.int64)


def _orient(verts, tris, normals):
    tn = np.cross(verts[tris[:, 1]] - verts[tris[:, 0]], verts[tris[:, 2]] - verts[tris[:, 0]])
    flip = np.einsum('ij,ij->i', tn, normals[tris].mean(1)) < 0
    tris[flip] = tris[flip][:, [0, 2, 1]]
    return tris


# Baseball cap ('Hat'; the back-to-front 'backcap' is the same mesh turned round at runtime). The crown sits a little
# lower at the back, the brim is attached exactly on the crown's bottom edge (the old brim started ~1 cm inside it,
# which showed as a dark slot between brim and crown), curves down at the sides and has thickness.
CAP = dict(ax=0.104, az=0.117, cx=0.0, cz=0.003, y_front=1.701, y_back=1.676, brim=0.074, brim_half=1.15)
CAP_CROWN = [(0.00, 0.089), (0.30, 0.0875), (0.52, 0.084), (0.70, 0.078), (0.83, 0.068), (0.92, 0.054),
             (0.97, 0.036), (0.993, 0.018), (1.00, 0.0), (0.985, 0.012), (0.975, 0.030)]   # (s, dy): .. band, lining


def baseball_cap(nu=64, nb=24, cap=None):
    c = dict(CAP, **(cap or {}))
    th = np.linspace(0, 2 * math.pi, nu + 1); cos, sin = np.cos(th), np.sin(th)
    yb = lambda ct: c['y_back'] + (c['y_front'] - c['y_back']) * (0.5 + 0.5 * ct)   # band height round the head
    prof = np.array(CAP_CROWN)
    X = c['cx'] + prof[:, :1] * c['ax'] * sin[None]; Z = c['cz'] - prof[:, :1] * c['az'] * cos[None]
    wb = np.clip(prof[:, :1] / 0.9, 0, 1) ** 2                        # the band's tilt fades out toward the top
    Y = (yb(cos)[None] * wb + (c['y_front'] + c['y_back']) / 2 * (1 - wb)) + prof[:, 1:2]
    Pc = np.stack([X, Y, Z], -1); Nc = _grid_normals(Pc, True); Nc[0] = (0, 1, 0)
    if np.dot(Nc[3, 0], Pc[3, 0] - np.array([c['cx'], c['y_front'], c['cz']])) < 0: Nc = -Nc
    Tc = _grid_tris(len(prof), nu + 1, pole_first=True)
    seg = np.r_[0, np.cumsum(np.hypot(np.diff(prof[:, 0]) * 0.11, np.diff(prof[:, 1])))]
    UVc = np.stack([prof[:, :1] * 0.11 * th[None] * 9, np.repeat(seg[:, None], nu + 1, 1) * 9], -1)
    # brim: top surface out, round the edge, underside back in; columns across theta in [-half, half]
    a = np.linspace(-c['brim_half'], c['brim_half'], nb + 1)
    ex, ez = c['ax'] * np.sin(a), -c['az'] * np.cos(a)                  # band ellipse point (relative to centre)
    nx, nz = np.sin(a) / c['ax'], -np.cos(a) / c['az']; nl = np.hypot(nx, nz); nx, nz = nx / nl, nz / nl   # outward
    L = c['brim'] * np.cos(a * 1.1) ** 1.1 + 0.008                    # tapers to nothing at the sides
    rows = [(0.0, 0.0), (0.25, 0.0), (0.5, 0.0), (0.75, 0.0), (1.0, 0.0), (1.0, -1.0), (0.75, -1.0), (0.5, -1.0), (0.25, -1.0), (0.0, -1.0)]
    Pb = []
    for r, under in rows:
        drop = 0.016 * r ** 1.6 + 0.012 * np.sin(a) ** 2 * r ** 1.3      # slopes down, more at the sides
        y = yb(np.cos(a)) + 0.004 - drop + under * 0.005                # the root tucks just under the crown's edge
        Pb.append(np.stack([c['cx'] + ex * 0.97 + nx * L * r, y, c['cz'] + ez * 0.97 + nz * L * r], -1))
    Pb = np.array(Pb); Nb = _grid_normals(Pb, False)
    if Nb[1, nb // 2, 1] < 0: Nb = -Nb
    Tb = _grid_tris(len(rows), nb + 1) + Pc.shape[0] * Pc.shape[1]
    UVb = np.stack([np.repeat((a * 0.11 * 9)[None], len(rows), 0), np.repeat(np.arange(len(rows))[:, None] * 0.25, nb + 1, 1)], -1)
    verts = np.concatenate([Pc.reshape(-1, 3), Pb.reshape(-1, 3)]); normals = np.concatenate([Nc.reshape(-1, 3), Nb.reshape(-1, 3)])
    uvs = np.concatenate([UVc.reshape(-1, 2), UVb.reshape(-1, 2)]); tris = _orient(verts, np.concatenate([Tc, Tb]), normals)
    return verts, tris, uvs, normals


def brim_leash(v, band=None):
    """Cloth leash (m) for glTF-coordinate vertices: 0 on the crown, up to 0.015 at the brim's edge."""
    b = dict(BAND, **(band or {})); v = np.asarray(v, dtype=float)
    s = np.hypot((v[:, 0] - b['cx']) / b['ax'], (v[:, 2] - b['cz']) / b['az'])
    return np.clip((s - 1.0) / (PROFILE[15][0] - 1.0), 0, 1) * 0.015


def to_blender(v):
    v = np.asarray(v, dtype=float)
    return np.stack([v[..., 0], -v[..., 2], v[..., 1]], axis=-1)

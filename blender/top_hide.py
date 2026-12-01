"""Skin hidden under each top (v2.5.1), pure numpy (+ scipy if present): used by tools/patch_athlete_glb.py.

The mannequin's chest / shoulders poked through tight tops as skin-coloured specks (worst on the tee). For every top
this marks the body vertices that the top fully covers; the game stops drawing those (models.js, `_hide_top`), the
same way `_HIDE_ARMS` / `_HIDE_LEGS` work for long sleeves and long pants.

A vertex counts as covered by a top when its nearest top vertex is close (< 3.5 cm), faces the same way, lies behind
the top's surface (or less than 4 mm out), lies at least
`EDGE` from the top's open edges (neck, sleeves, hem - so cloth swinging off the body never opens a hole) and the
vertex is above the waist band (a top tucked into a skort is clipped there).
Bits, in models.js OUTFIT_MESHES.top order: tee 1, polo 2, tank 4, dress 8, long 16, hoodie 32, sweater 64, jersey 128.
"""
import numpy as np

TOP_ORDER = ['tee', 'polo', 'tank', 'dress', 'long', 'hoodie', 'sweater', 'jersey']
EDGE, NEAR, WAIST_Y = 0.045, 0.035, 1.06


def _nearest(Q, P):
    try:
        from scipy.spatial import cKDTree
        d, i = cKDTree(Q).query(P)
        return d, i
    except ImportError:   # slow fallback (Blender's Python has no scipy)
        i = np.empty(len(P), np.int64); d = np.empty(len(P))
        for k in range(0, len(P), 512):
            dd = ((P[k:k + 512, None, :] - Q[None, :, :]) ** 2).sum(-1)
            i[k:k + 512] = dd.argmin(1); d[k:k + 512] = np.sqrt(dd.min(1))
        return d, i


def boundary_verts(tris, n):
    e = np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), axis=1)
    u, c = np.unique(e, axis=0, return_counts=True)
    b = np.zeros(n, bool); b[u[c == 1].ravel()] = True
    return b


def covered(P, NB, Q, NQ, tris):
    """Body verts P (normals NB) fully covered by the garment (verts Q, normals NQ, triangles tris). glTF coords."""
    # weld the garment by position first (UV seams would otherwise look like open edges)
    key = np.round(Q / 1e-5).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel()
    wb = boundary_verts(inv[tris], inv.max() + 1)
    bpts = Q[np.array([np.flatnonzero(inv == w)[0] for w in np.flatnonzero(wb)])] if wb.any() else np.zeros((0, 3))
    d, i = _nearest(Q, P)
    edge_d = _nearest(bpts, P)[0] if len(bpts) else np.full(len(P), 9.0)
    facing = np.einsum('ij,ij->i', NB, NQ[i]) > 0.3
    under = np.einsum('ij,ij->i', P - Q[i], NQ[i]) < 0.004          # behind the garment's surface (or only just out)
    return (d < NEAR) & facing & under & (edge_d > EDGE) & (P[:, 1] > WAIST_Y)


def hide_top_bits(P, NB, tops):
    """tops: {name: (Q, NQ, tris)} for names in TOP_ORDER -> float bit mask per body vertex."""
    bits = np.zeros(len(P), np.float32)
    for k, name in enumerate(TOP_ORDER):
        if name in tops:
            bits += covered(P, NB, *tops[name]).astype(np.float32) * (1 << k)
    return bits

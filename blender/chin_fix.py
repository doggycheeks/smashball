"""Shorter chin (v2.2.1), pure numpy: used by build_character.py (Blender) and tools/patch_athlete_glb.py.

The mannequin's jaw hung low and jutted forward (a long "extruded" chin, worst from the side). This pulls the lower
face up ~1.1 cm and the chin tip back ~1 cm, fading out at the mouth line and above the neck so nothing else moves.
Coordinates: glTF / three.js (Y up, the athlete faces -Z). Blender (x, y, z) = three (x, -z, y).
"""
import numpy as np


def chin_offset(P):
    """Displacement (N,3) that shortens the lower face: up and back below the mouth, 0 at the mouth and the neck."""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ss = lambda e0, e1, q: np.clip((q - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((q - e0) / (e1 - e0), 0, 1))
    below = ss(1.600, 1.560, y)                    # 0 at the mouth line .. 1 at the chin
    neck = ss(1.512, 1.542, y)                     # fades to 0 on the neck
    front = ss(0.035, -0.06, z)                    # the jaw and chin, not the back of the head / neck
    side = 1 - 0.35 * ss(0.03, 0.075, np.abs(x))   # a bit less at the jaw corners
    w = below * neck * front * side
    d = np.zeros_like(P)
    d[:, 1] = 0.011 * w                            # chin up
    d[:, 2] = 0.010 * w * ss(-0.03, -0.10, z)      # chin tip back (z is forward-negative)
    d[:, 0] = -x * 0.10 * w                        # jaw a touch narrower
    return d


def chin_offset_blender(Q):
    """Same offset for Blender coordinates (Z up)."""
    Q = np.asarray(Q, dtype=float)
    d = chin_offset(np.stack([Q[:, 0], Q[:, 2], -Q[:, 1]], axis=-1))
    return np.stack([d[:, 0], -d[:, 2], d[:, 1]], axis=-1)

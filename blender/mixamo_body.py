"""v1.8 body from the Mixamo mannequin (Ch36_nonPBR.fbx in the project folder).

The mannequin is fitted onto the game's own skeleton (build_character.py joints), so every clip, the arm IK and the
grip keep working unchanged:
  1. rest pose: turned to face +Y, each Mixamo bone mapped onto the matching game joint (T-pose -> the game's A-pose,
     limbs stretched along their axis to the game's lengths), blended with Mixamo's own skin weights;
  2. right hand: fingers and thumb curled around the paddle handle (solved per finger against the handle cylinder),
     left hand relaxed; hands scaled to the game's proportions;
  3. the mannequin's "cracks" (groove rings at the neck, shoulders, wrists and waist) are smoothed away;
  4. the faceless head is morphed onto the game's sculpted head surface (nose, brow, eye sockets, cheekbones,
     chin, lips) so the eyes / lids / brows / lips and every hair style and hat fit exactly as before.
Mixamo's weights are also handed back (mapped onto the game's bones) for skinning: they are far better than the
distance-based weights the skin-modifier body used.

load_fbx() needs bpy; fit() is plain numpy (testable from the npz dump)."""
import math
import numpy as np

# Mixamo bone -> game bone (for the skin weights)
WMAP = {'Hips': 'hips', 'Spine': 'spine', 'Spine1': 'chest', 'Spine2': 'chest', 'Neck': 'neck', 'Head': 'head',
        'HeadTop_End': 'head'}
for _s, _g in (('Right', 'R'), ('Left', 'L')):
    WMAP.update({_s + 'Shoulder': 'clavicle.' + _g, _s + 'Arm': 'upperarm.' + _g, _s + 'ForeArm': 'forearm.' + _g,
                 _s + 'Hand': 'hand.' + _g, _s + 'UpLeg': 'thigh.' + _g, _s + 'Leg': 'shin.' + _g,
                 _s + 'Foot': 'foot.' + _g, _s + 'ToeBase': 'toe.' + _g, _s + 'Toe_End': 'toe.' + _g})
    for _f in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky'):
        for _k in range(1, 5):
            WMAP['%sHand%s%d' % (_s, _f, _k)] = 'hand.' + _g
FINGERS = ('Index', 'Middle', 'Ring', 'Pinky')


def load_fbx(path):
    """Import the FBX (bpy), return the mesh / weights / bones turned to face +Y (Blender front is -Y)."""
    import bpy
    before = set(bpy.data.objects); acts = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=path)
    for a in list(bpy.data.actions):          # the FBX's own take is not used (and would be exported)
        if a not in acts: bpy.data.actions.remove(a)
    new = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in new if o.type == 'ARMATURE'); ob = next(o for o in new if o.type == 'MESH')
    me = ob.data; mw = ob.matrix_world
    V = np.array([tuple(mw @ v.co) for v in me.vertices])
    F = [list(p.vertices) for p in me.polygons]
    names = [g.name.split(':')[-1] for g in ob.vertex_groups]
    W = np.zeros((len(V), len(names)))
    for v in me.vertices:
        for g in v.groups:
            W[v.index, g.group] = g.weight
    B = {}
    for b in arm.data.bones:
        B[b.name.split(':')[-1]] = (np.array(arm.matrix_world @ b.head_local), np.array(arm.matrix_world @ b.tail_local))
    for o in new:
        d, typ = o.data, o.type; bpy.data.objects.remove(o)
        if d is not None and d.users == 0:
            {'MESH': bpy.data.meshes, 'ARMATURE': bpy.data.armatures}.get(typ, bpy.data.meshes).remove(d)
    for im in list(bpy.data.images):          # the mannequin's 4k textures are not used
        if im.users == 0 or im.name.startswith('Ch36'): bpy.data.images.remove(im)
    for m in list(bpy.data.materials):
        if m.users == 0: bpy.data.materials.remove(m)
    fl = np.array([-1.0, -1.0, 1.0])
    return {'V': V * fl, 'F': F, 'W': W, 'names': names,
            'BH': {k: h * fl for k, (h, t) in B.items()}, 'BT': {k: t * fl for k, (h, t) in B.items()}}


def from_npz(d):
    off = np.r_[0, np.cumsum(d['FN'])]
    F = [list(d['FL'][off[i]:off[i + 1]]) for i in range(len(d['FN']))]
    bn = list(d['bn'])
    return {'V': d['V'], 'F': F, 'W': d['W'], 'names': list(d['names']),
            'BH': {n: d['BH'][i] for i, n in enumerate(bn)}, 'BT': {n: d['BT'][i] for i, n in enumerate(bn)}}


# ----------------------------------------------------------------------------------------------- small math
def unit(v):
    return v / np.linalg.norm(v)


def rot_between(a, b):
    a, b = unit(a), unit(b); v = np.cross(a, b); c = float(a @ b)
    if np.linalg.norm(v) < 1e-9:
        return np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K * (1 / (1 + c))


def rot_axis(k, ang):
    k = unit(k); K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + math.sin(ang) * K + (1 - math.cos(ang)) * K @ K


class Aff:
    """x -> M x + t"""
    def __init__(self, M=None, t=None):
        self.M = np.eye(3) if M is None else M; self.t = np.zeros(3) if t is None else t

    def __call__(self, p):
        return p @ self.M.T + self.t

    def __matmul__(self, o):          # self after o
        return Aff(self.M @ o.M, self.M @ o.t + self.t)


def seg_map(h, t, h2, t2, stretch=True):
    """Affine map of segment (h, t) onto (h2, t2): minimal rotation, optional stretch along the bone only."""
    d = unit(t - h); R = rot_between(t - h, t2 - h2)
    s = np.linalg.norm(t2 - h2) / np.linalg.norm(t - h) if stretch else 1.0
    S = np.eye(3) + (s - 1) * np.outer(d, d)
    M = R @ S
    return Aff(M, h2 - M @ h)


def about(p, R):
    """rotation R about point p"""
    return Aff(R, p - R @ p)


# ----------------------------------------------------------------------------------------------- mesh helpers
def edges_of(F):
    E = set()
    for f in F:
        for a, b in zip(f, f[1:] + f[:1]):
            E.add((min(a, b), max(a, b)))
    return np.array(sorted(E))


def vnormals(V, F):
    N = np.zeros_like(V)
    for f in F:
        p = V[f]
        for i in range(1, len(f) - 1):
            N[[f[0], f[i], f[i + 1]]] += np.cross(p[i] - p[0], p[i + 1] - p[0])
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)


def laplace(V, E, sel_w, iters, lam=0.5, mu=-0.53):
    """Taubin smoothing (no shrinking), per-vertex strength sel_w in 0..1."""
    n = len(V); deg = np.bincount(E.ravel(), minlength=n).astype(float)[:, None]
    for it in range(iters * 2):
        S = np.zeros_like(V); np.add.at(S, E[:, 0], V[E[:, 1]]); np.add.at(S, E[:, 1], V[E[:, 0]])
        L = S / np.maximum(deg, 1) - V
        V = V + (lam if it % 2 == 0 else mu) * sel_w[:, None] * L
    return V


def grow(E, seed, rings):
    m = seed.copy()
    for _ in range(rings):
        nb = m.copy(); nb[E[m[E[:, 0]], 1]] = True; nb[E[m[E[:, 1]], 0]] = True; m = nb
    return m


# ----------------------------------------------------------------------------------------------- the fit
def fit(D, J, head_point=None, HC=None, hand_scale=0.92, handle_r=0.0225, grip_dir=None, diag=65.0, idx_off=0.0, pdepth=0.005, neck_top=1.625, cut=False, muscle=1.0, log=print):
    """D: load_fbx() output. J: game joints (dict of np arrays, right side; left = mirrored x).
    Returns dict: V (fitted verts), F, W (n x bones, game bone names in WN), fist (grip point), info."""
    V0 = D['V']; F = D['F']; BH = D['BH']; BT = D['BT']; names = D['names']; W0 = D['W']
    col = {n: i for i, n in enumerate(names)}
    mir = lambda p: p * np.array([-1.0, 1, 1])
    X = {}                                        # Mixamo bone -> Aff (rest -> fitted)

    # trunk: Mixamo spine joints onto the game's straight spine
    hips_t, spine_t, chest_t, neck_t = J['hips'], J['spine'], J['chest'], J['neck']
    sp2 = chest_t + (neck_t - chest_t) * ((BH['Spine2'][2] - BH['Spine1'][2]) / (BH['Neck'][2] - BH['Spine1'][2]))
    X['Hips'] = seg_map(BH['Hips'], BH['Spine'], hips_t, spine_t)
    X['Spine'] = seg_map(BH['Spine'], BH['Spine1'], spine_t, chest_t)
    X['Spine1'] = seg_map(BH['Spine1'], BH['Spine2'], chest_t, sp2)
    X['Spine2'] = seg_map(BH['Spine2'], BH['Neck'], sp2, neck_t)
    # head: rigid, placed so the mannequin's head centre lands on the game's head centre HC (sizes already match)
    hv = V0[(V0[:, 2] > BH['Head'][2] + 0.03) & (np.abs(V0[:, 0]) < 0.12)]
    hc_rest = (hv.min(0) + hv.max(0)) / 2
    up_rest = unit(BT['Head'] - BH['Head']); R_head = rot_between(up_rest, np.array([0, 0, 1.0]))
    head_h = HC - R_head @ (hc_rest - BH['Head'])
    X['Head'] = Aff(R_head, head_h - R_head @ BH['Head'])
    X['Neck'] = seg_map(BH['Neck'], BH['Head'], neck_t, head_h)
    log('  mixamo fit: head centre rest %s -> %s, neck stretch %.2f' % (np.round(hc_rest, 3), np.round(HC, 3),
        np.linalg.norm(head_h - neck_t) / np.linalg.norm(BH['Head'] - BH['Neck'])))

    for S, f in (('Right', lambda p: p), ('Left', mir)):
        X[S + 'Shoulder'] = seg_map(BH[S + 'Shoulder'], BH[S + 'Arm'], X['Spine2'](BH[S + 'Shoulder']), f(J['SH']))
        X[S + 'Arm'] = seg_map(BH[S + 'Arm'], BH[S + 'ForeArm'], f(J['SH']), f(J['ELB']))
        X[S + 'ForeArm'] = seg_map(BH[S + 'ForeArm'], BH[S + 'Hand'], f(J['ELB']), f(J['WRI']))
        # hand: forearm's rotation (no extra twist), uniform scale about the wrist
        Rf = X[S + 'ForeArm'].M @ np.linalg.inv(np.eye(3) + (np.linalg.norm(f(J['WRI']) - f(J['ELB'])) /
               np.linalg.norm(BH[S + 'Hand'] - BH[S + 'ForeArm']) - 1) * np.outer(unit(BH[S + 'Hand'] - BH[S + 'ForeArm']),
                                                                                    unit(BH[S + 'Hand'] - BH[S + 'ForeArm'])))
        Mh = Rf * hand_scale
        X[S + 'Hand'] = Aff(Mh, f(J['WRI']) - Mh @ BH[S + 'Hand'])
        X[S + 'UpLeg'] = seg_map(BH[S + 'UpLeg'], BH[S + 'Leg'], f(J['HIP']), f(J['KNEE']))
        X[S + 'Leg'] = seg_map(BH[S + 'Leg'], BH[S + 'Foot'], f(J['KNEE']), f(J['ANK']))
        X[S + 'Foot'] = seg_map(BH[S + 'Foot'], BH[S + 'ToeBase'], f(J['ANK']), f(J['BALLF']))
        X[S + 'ToeBase'] = seg_map(BH[S + 'ToeBase'], BH[S + 'Toe_End'], f(J['BALLF']), f(J['TOE']))

    # ---- hands: curls in the REST frame, then the hand map
    info = {}
    fist = None
    for S, side in (('Right', 1), ('Left', -1)):
        Hh = BH[S + 'Hand']
        u = unit(BH[S + 'HandMiddle1'] - Hh)
        n_palm = unit(np.array([0, 0, -1.0]) - u * (-u[2]))            # T-pose: palms face down
        chains = {}
        for fn in FINGERS + ('Thumb',):
            js = [BH['%sHand%s%d' % (S, fn, k)] for k in range(1, 5)] + [BT['%sHand%s4' % (S, fn)]]
            chains[fn] = np.array(js)
        C = {}                                     # bone -> Aff in rest frame
        # v1.8.1: close the mannequin's spread fingers (T-pose spread) toward the middle finger before curling, so a
        # fist / cupped hand reads as one hand instead of four separate claws
        PRE = {}
        um = chains['Middle'][1] - chains['Middle'][0]; um = unit(um - n_palm * (um @ n_palm))
        for fn in FINGERS:
            uf = chains[fn][1] - chains[fn][0]; uf = unit(uf - n_palm * (uf @ n_palm))
            ang = math.atan2(float(np.cross(um, uf) @ n_palm), float(um @ uf))
            PRE[fn] = about(chains[fn][0], rot_axis(n_palm, -0.95 * ang))
            chains[fn] = PRE[fn](chains[fn])
        if S == 'Right':
            # v1.8.4 "fist first": every finger lies on a circle of the handle's size (+ its own thickness), as in a
            # real power grip; the handle axis is the line through those circles' centres; then the wrist turns so
            # that axis matches the game's grip direction (GRIP_DIR); the thumb closes the fist on the other side.
            Ah0 = X[S + 'Hand']
            r_rest = handle_r / hand_scale
            centers, axes = {}, {}
            for fn in FINGERS:
                ch = chains[fn]; uf = unit(ch[1] - ch[0]); k = unit(np.cross(uf, n_palm))
                rf = {'Index': 0.0098, 'Middle': 0.0102, 'Ring': 0.0096, 'Pinky': 0.0086}[fn]
                R = r_rest + rf + 0.001
                L = np.linalg.norm(np.diff(ch[:4], axis=0), axis=1)              # phalanx lengths (joint 3 = tip)
                th = 2 * np.arcsin(np.clip(L / (2 * R), 0, 1))                   # angle each phalanx spans on the circle
                lead = {'Index': 0.10, 'Middle': 0.16, 'Ring': 0.22, 'Pinky': 0.28}[fn]   # how far the knuckle bends in
                angs = (th[0] / 2 + lead, (th[0] + th[1]) / 2, (th[1] + th[2]) / 2)
                C.update(curl_affs(S, fn, ch, k, angs, PRE[fn]))
                pts = pose_chain(ch, k, angs)
                # circle centre: from the MCP, R along the bent proximal phalanx's inward normal
                d1 = unit(pts[1] - pts[0]); inward = unit(np.cross(k, d1))
                if inward @ n_palm < 0: inward = -inward
                centers[fn] = pts[0] + d1 * (L[0] / 2) + inward * np.sqrt(max(R * R - (L[0] / 2) ** 2, 0))
                info[fn] = np.degrees(angs)
            Cs = np.array([centers[fn] for fn in FINGERS]); c0 = Cs.mean(0)
            g_fist = unit(np.linalg.svd(Cs - c0)[2][0])
            if g_fist @ (centers['Index'] - centers['Pinky']) < 0: g_fist = -g_fist  # handle tip points out past the index
            # wrist: the smallest turn that makes the fist's axis run along GRIP_DIR
            gw = unit(Ah0.M @ g_fist)
            Rw = rot_between(gw, grip_dir)
            X[S + 'Hand'] = Ah = Aff(Rw @ Ah0.M, Rw @ (Ah0.t - Ah0(Hh)) + Ah0(Hh))
            info['wrist_dev'] = (round(math.degrees(math.acos(np.clip(gw @ grip_dir, -1, 1))), 1), 0)
            g_rest = g_fist
            dist_axis = lambda P: np.linalg.norm(np.cross(P - c0, g_rest), axis=-1)
            fist = Ah(c0)
            info['handle_rest'] = (c0, g_rest)
            log('  fist: loop centres off the axis by %.1f mm max, wrist turned %.0f deg' %
                (np.max(np.linalg.norm(np.cross(Cs - c0, g_fist), axis=1)) * 1000, info['wrist_dev'][0]))
            # thumb: wraps the other side of the handle, its tip by the index finger's middle phalanx
            th = chains['Thumb']
            idx = chains['Index']; kI = unit(np.cross(unit(idx[1] - idx[0]), n_palm))
            # target: the middle of the open side of the fist (between the index fingertip and the palm), on the handle
            ip = pose_chain(idx, kI, np.radians(info['Index']))
            e1 = unit((ip[0] - c0) - g_fist * ((ip[0] - c0) @ g_fist)); e2 = np.cross(g_fist, e1)
            ang_of = lambda P: math.atan2((P - c0) @ e2, (P - c0) @ e1)
            dirn = 1 if ang_of(ip[2]) > 0 else -1                   # which way round the fingers wrap
            wrap = (ang_of(ip[3]) * dirn) % (2 * math.pi)          # MCP at angle 0
            a_gap = dirn * (wrap + (2 * math.pi - wrap) / 2)
            gap_dir = math.cos(a_gap) * e1 + math.sin(a_gap) * e2
            ax_s = (ip[0] - c0) @ g_fist
            # (shake-hands grip: the thumb lies along that side of the handle, pointing up it toward the face)
            s_cmc = (th[0] - c0) @ g_fist
            idx_mid = c0 + g_fist * (s_cmc + 0.075) + (r_rest + 0.0115) * gap_dir
            gap_line = lambda P: np.linalg.norm(np.cross(P - (c0 + (r_rest + 0.0115) * gap_dir), g_fist))   # anywhere along it
            rng = np.random.default_rng(3)
            def thumb_pose(p):
                R1 = rot_axis(p[:3], np.linalg.norm(p[:3])) if np.linalg.norm(p[:3]) > 1e-9 else np.eye(3)
                A1 = about(th[0], R1)
                pts = A1(th.copy())
                toward = c0 - pts[1]; toward = toward - g_rest * (toward @ g_rest)
                kk = unit(np.cross(unit(pts[2] - pts[1]), unit(toward)) + 1e-12)
                A2 = about(pts[1], rot_axis(kk, p[3])) @ A1
                pts2 = A2(th.copy())
                A3 = about(pts2[2], rot_axis(kk, p[4])) @ A2
                return A1, A2, A3, A3(th.copy())
            def thumb_cost(p):
                A1, A2, A3, pts = thumb_pose(p)
                samp = np.concatenate([pts[i] + (pts[i + 1] - pts[i]) * np.linspace(0.3, 1, 3)[:, None] for i in (1, 2)])
                dd = dist_axis(samp) - (r_rest + 0.0115)
                c = (np.minimum(dd, 0) ** 2).sum() * 60 + (np.maximum(dd, 0) ** 2).sum() * 4
                c += 3.0 * np.sum((pts[3] - idx_mid) ** 2)
                # don't pass through the palm / fingers: keep the thumb's joints out of the finger loops' inside
                c += 2e-4 * max(0.0, np.linalg.norm(p[:3]) - 1.2) ** 2
                return c
            cur = np.array([0.0, 0.0, 0.0, 0.3, 0.3]); cur_cost = thumb_cost(cur); step = 0.5
            for it in range(8000):
                cand = cur + rng.normal(0, step, 5) * np.array([0.6, 0.6, 0.6, 1, 1])
                cand[3] = np.clip(cand[3], 0.0, 1.4); cand[4] = np.clip(cand[4], 0.0, 1.4)
                cc = thumb_cost(cand)
                if cc < cur_cost:
                    cur, cur_cost = cand, cc
                if it % 1000 == 999:
                    step *= 0.6
            A1, A2, A3, pts = thumb_pose(cur)
            C[S + 'HandThumb1'] = A1; C[S + 'HandThumb2'] = A2; C[S + 'HandThumb3'] = A3
            info['thumb'] = (np.round(cur, 2), cur_cost)
            log('  thumb: tip %.1f mm from the index finger, CMC->target %.1f mm, thumb length %.1f mm, tip %.1f mm off the handle surface' %
                (np.linalg.norm(pts[3] - idx_mid) * 1000, np.linalg.norm(idx_mid - th[0]) * 1000, np.linalg.norm(np.diff(th[:4], axis=0), axis=1).sum() * 1000,
                 (dist_axis(pts[3:4])[0] - r_rest) * 1000))
        else:
            for fn in FINGERS:
                ch = chains[fn]; uf = unit(ch[1] - ch[0]); k = unit(np.cross(uf, n_palm))
                # v1.8.1: a loosely cupped hand (it cradles the paddle's throat in the ready stance and hangs
                # naturally otherwise; the flat, spread mannequin hand looked like it was slapping the paddle)
                a = {'Index': (10, 16, 10), 'Middle': (12, 18, 12), 'Ring': (15, 21, 13), 'Pinky': (18, 24, 14)}[fn]   # v1.8.5: nearly flat (it lies on the back of the paddle)
                C.update(curl_affs(S, fn, ch, k, np.radians(a), PRE[fn]))
            th = chains['Thumb']
            k = unit(np.cross(unit(th[1] - th[0]), n_palm))
            # v1.8.5: the thumb tucked in beside the index finger, in the palm's plane (it stuck out below the palm
            # and poked through the paddle when the hand lay flat on it), nearly straight
            td = unit(th[3] - th[0]); tgt_d = unit(td - n_palm * (td @ n_palm) * 0.9)
            C[S + 'HandThumb1'] = about(th[0], rot_between(td, tgt_d))
            p1 = C[S + 'HandThumb1'](th[1]); p2 = C[S + 'HandThumb1'](th[2])
            k2 = unit(np.cross(unit(p2 - p1), n_palm))
            C[S + 'HandThumb2'] = about(p1, rot_axis(k2, math.radians(8))) @ C[S + 'HandThumb1']
            C[S + 'HandThumb3'] = about(C[S + 'HandThumb2'](th[2]), rot_axis(k2, math.radians(8))) @ C[S + 'HandThumb2']
            log('  left thumb: %.0f deg out of the palm plane before, %.0f after' % (math.degrees(math.asin(abs(td @ n_palm))),
                math.degrees(math.asin(abs(unit(C[S + 'HandThumb3'](th[3]) - th[0]) @ n_palm)))))
        for b, A in C.items():
            X[b] = X[S + 'Hand'] @ A
    X['HeadTop_End'] = X['Head']
    for S in ('Right', 'Left'):
        X[S + 'Toe_End'] = X[S + 'ToeBase']
        for fn in FINGERS + ('Thumb',):
            X['%sHand%s4' % (S, fn)] = X['%sHand%s3' % (S, fn)]

    # ---- blend (linear skinning with the mannequin's own weights), seams smoothed first
    V0, rings = smooth_cracks(V0, F, edges_of(F), log)
    Vn = np.zeros_like(V0)
    for i, n in enumerate(names):
        w = W0[:, i]; s = w > 0
        if not s.any():
            continue
        Vn[s] += w[s, None] * X[n](V0[s])
    Vn /= W0.sum(1, keepdims=True)

    # ---- game-bone weights
    WN = []
    for n in names:
        if WMAP[n] not in WN:
            WN.append(WMAP[n])
    Wg = np.zeros((len(V0), len(WN)))
    for i, n in enumerate(names):
        Wg[:, WN.index(WMAP[n])] += W0[:, i]
    Wg /= Wg.sum(1, keepdims=True)
    # where the skin shows (clothes would only hide it, and over-bulging muscles poke through sleeves): forearms,
    # the lower upper arm, knees and calves
    col = {b: i for i, b in enumerate(WN)}
    dS = np.minimum(np.linalg.norm(Vn - J['SH'], axis=1), np.linalg.norm(Vn - J['SH'] * np.array([-1, 1, 1.0]), axis=1))
    vis = (Wg[:, col['forearm.R']] + Wg[:, col['forearm.L']] +
           (Wg[:, col['upperarm.R']] + Wg[:, col['upperarm.L']]) * np.clip((dS - 0.12) / 0.06, 0, 1) +
           Wg[:, col['shin.R']] + Wg[:, col['shin.L']] +
           (Wg[:, col['thigh.R']] + Wg[:, col['thigh.L']]) * np.clip((0.66 - Vn[:, 2]) / 0.06, 0, 1))
    # v1.8.4: the palm presses flat against the handle (it sat a few mm inside it, showing as skin patches on the
    # grip): right-hand vertices inside the handle are pushed out onto its surface, eased into their neighbours
    if fist is not None:
        hcol = WN.index('hand.R'); E_ = edges_of(F)
        rel = Vn - fist; al = rel @ grip_dir; pr = rel - np.outer(al, grip_dir); rr = np.linalg.norm(pr, axis=1)
        R_ = handle_r + 0.0012
        inside = (Wg[:, hcol] > 0.5) & (np.abs(al) < 0.08) & (rr < R_) & (rr > 1e-6)
        disp = np.zeros_like(Vn); disp[inside] = pr[inside] / rr[inside, None] * (R_ - rr[inside])[:, None]
        n_ = len(Vn); deg = np.bincount(E_.ravel(), minlength=n_)[:, None].astype(float)
        hand = Wg[:, hcol] > 0.5
        for _ in range(4):
            S_ = np.zeros_like(disp); np.add.at(S_, E_[:, 0], disp[E_[:, 1]]); np.add.at(S_, E_[:, 1], disp[E_[:, 0]])
            avg = S_ / np.maximum(deg, 1)
            disp = np.where((inside | ~hand)[:, None], disp, np.where((np.linalg.norm(avg, axis=1) > np.linalg.norm(disp, axis=1))[:, None], avg * 0.7, disp))
        Vn = Vn + disp
        log('  palm on the handle: %d vertices pushed out (max %.1f mm)' % (inside.sum(), np.linalg.norm(disp, axis=1).max() * 1000))
    Vm = define_muscles(Vn, F, Wg, WN, muscle, log, np.clip(vis, 0, 1)) if muscle > 0 else Vn   # applied to the skin after the clothes are cut
    if cut:
        Vn, F, Wg = cut_head(Vn, F, Wg, rings['neck'], HC, neck_top, log)
    return {'V': Vn, 'Vm': Vm, 'F': F, 'W': Wg, 'WN': WN, 'fist': fist, 'info': info, 'X': X}


def define_muscles(V, F, W, WN, k, log=print, mask=None):
    """Geometric unsharp mask: the mannequin's muscle shapes (pecs, abs, delts, biceps, quads, calves) are only a few
    millimetres deep, so under a flat skin colour they barely read. Amplify the body's own detail (the difference
    from a smoothed copy) on the torso and limbs - not on the head, hands or feet."""
    E = edges_of(F); n = len(V); deg = np.bincount(E.ravel(), minlength=n).astype(float)[:, None]
    Ls = V.copy()
    for _ in range(14):
        S = np.zeros_like(Ls); np.add.at(S, E[:, 0], Ls[E[:, 1]]); np.add.at(S, E[:, 1], Ls[E[:, 0]])
        Ls = Ls + 0.6 * (S / np.maximum(deg, 1) - Ls)
    col = {b: i for i, b in enumerate(WN)}
    keep = sum(W[:, col[b]] for b in WN if b.split('.')[0] in ('hips', 'spine', 'chest', 'clavicle', 'upperarm', 'forearm',
                                                                 'thigh', 'shin'))
    keep = np.clip((keep - 0.3) / 0.5, 0, 1) * (V[:, 2] < 1.47)
    if mask is not None: keep = keep * mask
    detail = V - Ls
    # only the bulges and valleys of the surface, not the general (convex) shape that smoothing also shrinks
    N = vnormals(V, F); dn = (detail * N).sum(1)
    dn = dn - laplace_w_mean(dn, E, 6)
    out = V + N * (dn * k * keep)[:, None]
    log('  muscles: detail x%.1f on %d vertices (max %.1f mm)' % (1 + k, int((keep > 0.5).sum()), np.abs(dn * k * keep).max() * 1000))
    return out


def laplace_w_mean(x, E, iters):
    n = len(x); deg = np.bincount(E.ravel(), minlength=n).astype(float)
    for _ in range(iters):
        S = np.zeros(n); np.add.at(S, E[:, 0], x[E[:, 1]]); np.add.at(S, E[:, 1], x[E[:, 0]])
        x = 0.5 * x + 0.5 * S / np.maximum(deg, 1)
    return x


def cut_head(V, F, W, ring, HC, top_z, log=print):
    """Remove the mannequin's (faceless) head at its neck seam and run the neck on up as a tube that ends inside
    the game's sculpted head (which carries the face, and which every hair style / hat is built around)."""
    Q = V[ring]; c = Q.mean(0); nrm = np.linalg.svd(Q - c)[2][2]
    if nrm[2] < 0: nrm = -nrm
    d = (V - c) @ nrm
    keep = d < 0.003
    Fk = [f for f in F if keep[f].all()]
    used = np.unique(np.concatenate(Fk)); remap = -np.ones(len(V), int); remap[used] = np.arange(len(used))
    V2 = V[used]; W2 = W[used]; F2 = [list(remap[f]) for f in Fk]
    # boundary loop(s): keep the one around the neck
    cnt = {}
    for f in F2:
        for a, b in zip(f, f[1:] + f[:1]):
            k = (min(a, b), max(a, b)); cnt[k] = cnt.get(k, 0) + 1
    bnd = [k for k, n in cnt.items() if n == 1]
    nb = {}
    for a, b in bnd:
        nb.setdefault(a, []).append(b); nb.setdefault(b, []).append(a)
    start = max(nb, key=lambda i: V2[i, 2]); loop = [start]; prev = None
    while True:
        nx = [j for j in nb[loop[-1]] if j != prev and (len(loop) < 2 or j != loop[-2])]
        if not nx or nx[0] == start: break
        prev = loop[-1]; loop.append(nx[0])
    # orient the loop like the kept faces' boundary edges, so the tube's faces wind the same way (outward normals)
    edir = {}
    for f in F2:
        for a, b in zip(f, f[1:] + f[:1]):
            edir[(a, b)] = True
    if (loop[0], loop[1]) in edir:
        loop = loop[::-1]
    loop = np.array(loop); P0 = V2[loop]; c0 = P0.mean(0)
    top_c = np.array([HC[0], HC[1] - 0.012, top_z])
    rel = P0 - c0; rel[:, 2] = 0
    # start tangent: the neck surface's own direction just below the cut (so the tube continues it, no crease)
    inner = {}
    for f in F2:
        for v in f:
            if v in nb:
                for o in f:
                    if o not in nb: inner.setdefault(v, set()).add(o)
    T0 = np.array([unit(V2[i] - V2[list(inner[i])].mean(0)) if i in inner else np.array([0, 0, 1.0]) for i in loop])
    P1 = top_c + rel * 0.9
    Ln = np.linalg.norm(P1 - P0, axis=1)[:, None]
    T1 = np.array([0, 0, 1.0])
    rows = 6; nv = [V2]; nw = [W2]; base = len(V2); prev_idx = loop
    Fn = list(F2)
    for k in range(1, rows + 1):
        t = k / rows
        h00, h10, h01, h11 = 2 * t ** 3 - 3 * t * t + 1, t ** 3 - 2 * t * t + t, -2 * t ** 3 + 3 * t * t, t ** 3 - t * t
        pos = h00 * P0 + h10 * T0 * Ln + h01 * P1 + h11 * T1 * Ln
        idx = np.arange(base, base + len(loop)); base += len(loop)
        nv.append(pos); nw.append(W2[loop])
        for i in range(len(loop)):
            j = (i + 1) % len(loop)
            Fn.append([int(prev_idx[i]), int(prev_idx[j]), int(idx[j]), int(idx[i])])
        prev_idx = idx
    Vt = np.concatenate(nv)
    # relax the junction (tube + a few rings of the neck below)
    E_ = edges_of(Fn); sel = np.zeros(len(Vt)); sel[len(V2):] = 1; sel[loop] = 1
    sel = laplace_w(sel, E_, 2) * (Vt[:, 2] > 1.45)
    Vt = laplace(Vt, E_, sel * 0.6, 4)
    log('  neck: cut at the seam (%d verts removed), tube %d x %d up to z %.3f' % (len(V) - len(V2), rows, len(loop), top_z))
    return Vt, Fn, np.concatenate(nw)


def pose_chain(ch, k, angs):
    """joint positions of a finger chain (5 points) curled about axis k: angles at joints 0,1,2."""
    pts = ch.copy()
    for j, a in enumerate(angs):
        R = rot_axis(k, a); p = pts[j].copy()
        pts[j + 1:] = (pts[j + 1:] - p) @ R.T + p
    return pts


def curl_affs(S, fn, ch, k, angs, pre=None):
    """ch: the chain AFTER `pre` (if given); the returned maps include `pre`."""
    out = {}; A = Aff(); pre = pre if pre is not None else Aff()
    for j, a in enumerate(angs):
        pj = A(ch[j])
        A = about(pj, rot_axis(k, a)) @ A
        out['%sHand%s%d' % (S, fn, j + 1)] = A @ pre
    return out


# ----------------------------------------------------------------------------------------------- clean-up
def smooth_cracks(V, F, E, log=print):
    """The mannequin's joint seams ("cracks" where the pieces meet: neck, shoulders, wrists, waist, ankles) are
    tight rings of tiny edges with a groove. Per seam: fit a plane to the ring, then relax a band around it.
    Works on the REST (T-pose, facing +Y) mesh."""
    L = np.linalg.norm(V[E[:, 0]] - V[E[:, 1]], axis=1)
    short = np.zeros(len(V), bool); short[E[L < 0.004].ravel()] = True
    x, y, z = V[:, 0], V[:, 1], V[:, 2]; ax = np.abs(x)
    zones = {'neck': (ax < 0.1) & (z > 1.47) & (z < 1.6),
             'shoulder.R': (x > 0.12) & (x < 0.26) & (z > 1.3), 'shoulder.L': (x < -0.12) & (x > -0.26) & (z > 1.3),
             'wrist.R': (x > 0.6) & (x < 0.72) & (z > 1.3), 'wrist.L': (x < -0.6) & (x > -0.72) & (z > 1.3),
             'waist': (ax < 0.25) & (z > 0.93) & (z < 1.06),
             'ankle.R': (x > 0.05) & (x < 0.25) & (z > 0.12) & (z < 0.22), 'ankle.L': (x < -0.05) & (x > -0.25) & (z > 0.12) & (z < 0.22)}
    wt = np.zeros(len(V)); rings = {}
    for nm, zone in zones.items():
        ring = short & zone
        if ring.sum() < 8:
            log('  seam %-10s not found' % nm); continue
        Q = V[ring]; c = Q.mean(0); nrm = np.linalg.svd(Q - c)[2][2]; rings[nm] = np.nonzero(ring)[0]
        rad = np.linalg.norm((Q - c) - np.outer((Q - c) @ nrm, nrm), axis=1).max()
        d = (V - c) @ nrm; rr = np.linalg.norm((V - c) - np.outer(d, nrm), axis=1)
        band = (np.abs(d) < 0.022) & (rr < rad * 1.35 + 0.01)
        # rebuild the groove: in a cylinder frame around the seam, each seam vertex takes the radius of a line
        # fitted (per angle) through the surface just above and below it
        e1 = unit(np.cross(nrm, [0.3, 0.5, 0.8] if abs(nrm[2]) < 0.9 else [1.0, 0, 0])); e2 = np.cross(nrm, e1)
        rel = V - c; th = np.arctan2(rel @ e2, rel @ e1)
        seam = band & (np.abs(d) < 0.009); sup = np.nonzero((np.abs(d) > 0.0105) & (np.abs(d) < 0.036) & (rr < rad * 1.35 + 0.01))[0]
        Vn = V.copy()
        for i in np.nonzero(seam)[0]:
            da = np.abs((th[sup] - th[i] + np.pi) % (2 * np.pi) - np.pi)
            k = sup[da < 0.22]
            if len(k) < 4 or (d[k] > 0).sum() < 2 or (d[k] < 0).sum() < 2:
                continue
            wk = 1 / (0.02 + da[da < 0.22])
            A_ = np.stack([np.ones(len(k)), d[k]], 1) * wk[:, None]
            a, b = np.linalg.lstsq(A_, rr[k] * wk, rcond=None)[0]
            Vn[i] = c + d[i] * nrm + (a + b * d[i]) * (np.cos(th[i]) * e1 + np.sin(th[i]) * e2)
        V = Vn
        w = np.clip(1 - np.abs(d) / 0.022, 0, 1) * band
        wt = np.maximum(wt, w * w * (3 - 2 * w))
        log('  seam %-10s %3d ring verts, plane n=%s, radius %.3f, band %d' % (nm, ring.sum(), np.round(nrm, 2), rad, band.sum()))
    return laplace(V, E, wt * 0.7, 6), rings


def laplace_w(w, E, iters):
    n = len(w); deg = np.bincount(E.ravel(), minlength=n).astype(float)
    for _ in range(iters):
        S = np.zeros(n); np.add.at(S, E[:, 0], w[E[:, 1]]); np.add.at(S, E[:, 1], w[E[:, 0]])
        w = np.maximum(w, S / np.maximum(deg, 1))
    return w


def sculpt_head(V, F, E, HC, head_point, log=print):
    """Morph the faceless head onto the game's sculpted head surface (same direction from HC), blending out
    down the neck."""
    d = V - HC; r = np.linalg.norm(d, axis=1); dn = d / r[:, None]
    target = np.array([head_point(*q) for q in dn])
    # weight: 1 on the skull / face, 0 on the neck: by the polar direction, steeper cut-off at the back (nape)
    front = np.clip(dn[:, 1], 0, 1)
    zc = -0.62 - 0.2 * front                                  # under the chin the face reaches lower
    w = np.clip((dn[:, 2] - (zc - 0.22)) / 0.22, 0, 1)
    w = w * w * (3 - 2 * w)
    w *= (r < 0.2)
    Vn = V + (target - V) * w[:, None]
    band = (w > 0.02) & (w < 0.98)
    Vn = laplace(Vn, E, band * 0.8 + (w >= 0.98) * 0.15, 4)
    log('  head: %d vertices sculpted' % (w > 0.5).sum())
    return Vn, w

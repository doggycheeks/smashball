"""Animation clips for the athlete rig (authored as FK keyframes, smooth Bezier interpolation).

Pose values are rotations in DEGREES about the armature axes as seen in the rest pose
(X = athlete's right, Y = forward, Z = up), applied down the hierarchy like FK:
  spine/chest X<0 = lean forward, Z<0 = turn to the right
  upperarm X>0 = raise arm forward, upperarm.R Y>0 / .L Y<0 = bring arm in toward the body
  forearm X>0 = bend elbow, thigh X>0 = lift knee forward, shin X<0 = bend knee, foot X>0 = toes up
  thigh.R Y<0 / .L Y>0 = leg out to the side
'hips_loc' moves the pelvis (metres, armature axes): z<0 = crouch.
Swing clips list their contact time (seconds); the game lines that frame up with the
paddle's contact moment so the body motion and the hitbox stay in sync.
"""
import bpy, math
from mathutils import Euler, Matrix, Quaternion, Vector

FPS = 30
ARM_TUCK = 20          # degrees: brings the rig's A-pose arms closer to the body in every clip
TORSO_A, TORSO_B = 0.155, 0.115   # v1.2: torso half-width / half-depth + arm radius (m): elbows/wrists stay outside
CONTACT = {}           # clip -> contact time in seconds (exported in the clip name list for the game)

READY = {'hips_loc': (0, -0.02, -0.075),
         'thigh.R': (26, -7, 0), 'thigh.L': (26, 7, 0), 'shin.R': (-48, 0, 0), 'shin.L': (-48, 0, 0),
         'foot.R': (22, 0, 0), 'foot.L': (22, 0, 0),
         'spine': (-12, 0, 0), 'chest': (-6, 0, 0), 'neck': (6, 0, 0), 'head': (10, 0, 0),
         'upperarm.R': (38, 22, 0), 'forearm.R': (62, 0, 0), 'upperarm.L': (38, -22, 0), 'forearm.L': (64, 0, 0)}
IDLE = {'hips_loc': (0, 0, -0.02),
        'thigh.R': (8, -4, 0), 'thigh.L': (8, 4, 0), 'shin.R': (-16, 0, 0), 'shin.L': (-16, 0, 0),
        'foot.R': (8, 0, 0), 'foot.L': (8, 0, 0), 'spine': (-4, 0, 0), 'chest': (-2, 0, 0), 'head': (4, 0, 0),
        'upperarm.R': (18, 22, 0), 'forearm.R': (42, 0, 0), 'upperarm.L': (12, -24, 0), 'forearm.L': (30, 0, 0)}


def smooth01_py(t):
    t = min(1.0, max(0.0, t)); return t * t * (3 - 2 * t)


def mix(a, b, k):
    """Blend two pose dicts."""
    out = {}
    for key in set(a) | set(b):
        va = a.get(key, (0, 0, 0)); vb = b.get(key, (0, 0, 0))
        out[key] = tuple(x + (y - x) * k for x, y in zip(va, vb))
    return out


def over(base, **kw):
    """base pose with some bones replaced: over(READY, chest=(..), **{'upperarm.L': (..)})."""
    d = dict(base)
    for k, v in kw.items():
        d[k.replace('_R', '.R').replace('_L', '.L') if k not in ('hips_loc',) else k] = v
    return d


def mirror_pose(p):
    """Left/right mirror (for backhand-ish variations)."""
    out = {}
    for k, (x, y, z) in p.items():
        if k == 'hips_loc':
            out[k] = (-x, y, z); continue
        nk = k[:-2] + ('.L' if k.endswith('.R') else '.R') if k.endswith(('.R', '.L')) else k
        out[nk] = (x, -y, -z)
    return out


class Animator:
    def __init__(self, rig):
        self.rig = rig
        rig.animation_data_create()
        for pb in rig.pose.bones:
            pb.rotation_mode = 'QUATERNION'
        self.rest = {pb.name: pb.bone.matrix_local.to_quaternion() for pb in rig.pose.bones}
        self.rest_m = {pb.name: pb.bone.matrix_local.to_3x3() for pb in rig.pose.bones}

    def basis(self, pose):
        """pose dict -> {bone: (location, quaternion)} in each bone's local (pose-basis) space."""
        out = {}
        for name, val in pose.items():
            if name == 'hips_loc':
                q = out.get('hips', (None, Quaternion()))[1]
                out['hips'] = (self.rest_m['hips'].inverted() @ Vector(val), q)
                continue
            if name not in self.rest:
                continue
            val = list(val)
            if name == 'upperarm.R': val[1] += ARM_TUCK      # undo the A-pose splay first ...
            if name == 'upperarm.L': val[1] -= ARM_TUCK
            # ... then raise: 'YXZ' applies Y (in/out) before X (forward), so arms swing forward, not out
            R = Euler([math.radians(v) for v in val], 'YXZ').to_quaternion()
            rq = self.rest[name]
            loc = out.get(name, (Vector(), None))[0]
            out[name] = (loc, rq.inverted() @ R @ rq)
        return out

    def apply(self, pose):
        for pb in self.rig.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
        for name, (loc, q) in self.basis(pose).items():
            pb = self.rig.pose.bones[name]
            pb.location = loc
            if q is not None:
                pb.rotation_quaternion = q

    # ---- v1.2: fast forward kinematics (armature space) for the anti-clipping pass
    def fk(self, pose):
        bas = self.basis(pose)
        if not hasattr(self, '_order'):
            self._order = [b.name for b in self.rig.data.bones]   # parents come before children
            self._restL = {b.name: b.matrix_local.copy() for b in self.rig.data.bones}
            self._par = {b.name: b.parent.name if b.parent else None for b in self.rig.data.bones}
            self._blen = {b.name: b.length for b in self.rig.data.bones}
        M = {}
        for n in self._order:
            loc, q = bas.get(n, (Vector(), None))
            B = Matrix.Translation(loc) @ (q if q is not None else Quaternion()).to_matrix().to_4x4()
            p = self._par[n]
            M[n] = (M[p] @ (self._restL[p].inverted() @ self._restL[n]) if p else self._restL[n]) @ B
        return M

    def torso_gap(self, M):
        """min over both arms of (elbow / mid-forearm / wrist) elliptic distance to the torso axis: <1 = inside."""
        sp, nk = M['spine'].translation, M['neck'].translation
        up = (nk - sp); L = up.length; up.normalize()
        lat = M['upperarm.R'].translation - M['upperarm.L'].translation
        lat = (lat - up * lat.dot(up)).normalized(); dep = lat.cross(up)
        res = {}
        for s in 'RL':
            E, Wr = M['forearm.' + s].translation, M['hand.' + s].translation
            worst = 9
            for p in (E, (E + Wr) * 0.5, Wr):
                d = p - sp; y = d.dot(up)
                if -0.05 < y < L + 0.02:
                    worst = min(worst, math.hypot(d.dot(lat) / TORSO_A, d.dot(dep) / TORSO_B))
            res[s] = worst
        return res

    def clear_torso(self, poses, loop):
        """Push arms that pass through the chest outward (abduction), eased in/out over neighbouring frames."""
        n = len(poses); need = {'R': [0.0] * n, 'L': [0.0] * n}
        for i, p in enumerate(poses):
            g = self.torso_gap(self.fk(p))
            for s in 'RL':
                if g[s] >= 1: continue
                key = 'upperarm.' + s; sg = -1 if s == 'R' else 1   # R: Y<0 = out, L: Y>0 = out
                base = p.get(key, (0, 0, 0)); extra = 0
                for extra in range(4, 84, 4):
                    q = dict(p); q[key] = (base[0], base[1] + sg * extra, base[2])
                    if self.torso_gap(self.fk(q))[s] >= 1: break
                need[s][i] = extra
        changed = 0
        for s in 'RL':
            v = need[s]
            if not any(v): continue
            idx = (lambda j: j % n) if loop else (lambda j: min(n - 1, max(0, j)))
            dil = [max(v[idx(j)] for j in range(i - 3, i + 4)) for i in range(n)]            # start pushing early
            sm = [sum(dil[idx(j)] * w for j, w in zip(range(i - 3, i + 4), (1, 2, 3, 4, 3, 2, 1))) / 16 for i in range(n)]
            sm = [max(a, b) for a, b in zip(sm, v)]                                         # never less than needed
            key = 'upperarm.' + s; sg = -1 if s == 'R' else 1
            for i, p in enumerate(poses):
                if sm[i] > 0.01:
                    base = p.get(key, (0, 0, 0)); p[key] = (base[0], base[1] + sg * sm[i], base[2]); changed += 1
        return changed

    @staticmethod
    def sample(keys, t, loop):
        """Monotone cubic (PCHIP) interpolation of pose dicts: smooth, never overshoots a key."""
        T = [k[0] for k in keys]; P = [k[1] for k in keys]; n = len(T)
        chans = set().union(*[set(p) for p in P])
        if t <= T[0]: i = 0
        elif t >= T[-1]: i = n - 2
        else: i = max(j for j in range(n - 1) if T[j] <= t)
        h = T[i + 1] - T[i]; u = (t - T[i]) / h
        h00, h10, h01, h11 = 2*u**3 - 3*u**2 + 1, u**3 - 2*u**2 + u, -2*u**3 + 3*u**2, u**3 - u**2

        def slope(j, y):   # tangent at key j
            def d(a):      # secant a -> a+1 (wrapping for loops)
                if loop: a %= (n - 1)
                return (y[a + 1] - y[a]) / (T[a + 1] - T[a]), T[a + 1] - T[a]
            if j in (0, n - 1):
                if not loop: return 0.0                     # strokes start/end at rest: ease in/out
                (d0, h0), (d1, h1) = d(n - 2), d(0)
            else:
                (d0, h0), (d1, h1) = d(j - 1), d(j)
            if d0 * d1 <= 0: return 0.0
            w1, w2 = 2 * h1 + h0, h1 + 2 * h0
            return (w1 + w2) / (w1 / d0 + w2 / d1)
        out = {}
        for c in chans:
            comps = []
            for k in range(3):
                y = [p.get(c, (0, 0, 0))[k] for p in P]
                comps.append(h00 * y[i] + h10 * h * slope(i, y) + h01 * y[i + 1] + h11 * h * slope(i + 1, y))
            out[c] = tuple(comps)
        return out

    def min_z(self, pose):
        """lowest point of the (un-morphed) body + shoes in this pose, metres above the court"""
        import numpy as np
        self.apply(pose)
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        lo = 9.0
        for nm in ('Body', 'Shoes'):
            ob = bpy.data.objects.get(nm)
            if not ob: continue
            ev = ob.evaluated_get(dg); me = ev.to_mesh()
            co = np.empty(len(me.vertices) * 3, dtype=np.float32); me.vertices.foreach_get('co', co)
            co = co.reshape(-1, 3); M = np.array(ob.matrix_world)
            z = co @ M[2, :3] + M[2, 3]
            lo = min(lo, float(z.min()))
            ev.to_mesh_clear()
        return lo

    def fit_ground(self, name, poses, ground):
        """v1.8.9: shift the pelvis per frame so nothing goes below the court, and (weight ground(t)) so the body
        rests ON it - posing a lying body by hand always left it floating or sunk a few cm"""
        keys = {}
        for nm in ('Body', 'Shoes'):   # measure the base shape (the saved file has every body morph at 1.0)
            ob = bpy.data.objects.get(nm)
            if ob and ob.data.shape_keys:
                for kb in ob.data.shape_keys.key_blocks[1:]:
                    keys[(nm, kb.name)] = kb.value; kb.value = 0.0
        n = len(poses); need = []; lift = []
        for f, p in enumerate(poses):
            d = -self.min_z(p); w = ground(f / FPS)
            need.append(max(d, 0.0)); lift.append(w * d + (1 - w) * max(d, 0.0))
        sm = [sum(lift[min(n - 1, max(0, j))] * k for j, k in zip(range(i - 2, i + 3), (1, 2, 3, 2, 1))) / 9 for i in range(n)]
        for i, p in enumerate(poses):
            l = max(sm[i], need[i])
            x, y, z = p.get('hips_loc', (0, 0, 0)); p['hips_loc'] = (x, y, z + l)
        for (nm, kn), v in keys.items():
            bpy.data.objects[nm].data.shape_keys.key_blocks[kn].value = v
        print('  %s: pelvis fitted to the court, lift %.3f .. %.3f m' % (name, min(lift), max(lift)))

    def clip(self, name, keys, loop=False, contact=None, ground=None):
        """keys: [(time_seconds, pose_dict), ...]. v1.2: baked per frame (monotone cubic between the authored
        poses, exact quaternions, no per-component quaternion interpolation) with an anti-clipping pass."""
        act = bpy.data.actions.new(name)
        self.rig.animation_data.action = None
        nf = round(keys[-1][0] * FPS)
        poses = [self.sample(keys, f / FPS, loop) for f in range(nf + 1)]
        if loop: poses[-1] = dict(poses[0])
        fixed = self.clear_torso(poses, loop)
        if fixed: print('  %s: arms pushed clear of the torso on %d frame(s)' % (name, fixed))
        if ground: self.fit_ground(name, poses, ground)
        self.rig.animation_data.action = act
        prev = {}
        for f, pose in enumerate(poses):
            self.apply(pose)
            for pb in self.rig.pose.bones:
                q = pb.rotation_quaternion
                if pb.name in prev and q.dot(prev[pb.name]) < 0:   # stay in one hemisphere: no long-way spins
                    pb.rotation_quaternion = -q
                prev[pb.name] = pb.rotation_quaternion.copy()
                pb.keyframe_insert('rotation_quaternion', frame=1 + f)
                if pb.name == 'hips':
                    pb.keyframe_insert('location', frame=1 + f)
        try:
            for fc in self._fcurves(act):
                for kp in fc.keyframe_points:
                    kp.interpolation = 'LINEAR'
                if loop:
                    fc.modifiers.new('CYCLES')
        except Exception as e:
            print('fcurve tweak skipped:', e)
        trk = self.rig.animation_data.nla_tracks.new(); trk.name = name
        trk.strips.new(name, 1, act); trk.mute = True
        self.rig.animation_data.action = None
        if contact is not None:
            CONTACT[name] = contact
        return act

    @staticmethod
    def _fcurves(act):
        if hasattr(act, 'fcurves') and len(getattr(act, 'fcurves', [])):
            return list(act.fcurves)
        out = []   # Blender 4.4+ layered (slotted) actions
        for layer in getattr(act, 'layers', []):
            for strip in layer.strips:
                for cb in getattr(strip, 'channelbags', []):
                    out += list(cb.fcurves)
        return out


def build_all(rig):
    A = Animator(rig)
    # ------------------------------------------------------------ stances (loops)
    A.clip('idle', [(0, IDLE), (1.0, over(IDLE, chest=(-0.5, 0, 0), head=(6, 0, 0))), (2.0, IDLE)], loop=True)
    # ready: weight shifts side to side with a light bounce on the balls of the feet (v0.8)
    def ready_pose(ph):
        s = math.sin(ph * 2 * math.pi); b = 0.5 - 0.5 * math.cos(ph * 4 * math.pi)
        return over(READY, hips_loc=(0.012 * s, -0.02, -0.075 - 0.014 * b), chest=(-6 - 1.5 * b, 0, -3 * s),
                    shin_R=(-48 - 7 * b, 0, 0), shin_L=(-48 - 7 * b, 0, 0), thigh_R=(26 + 4 * b, -7, 0), thigh_L=(26 + 4 * b, 7, 0),
                    foot_R=(22 + 3 * b, 0, 0), foot_L=(22 + 3 * b, 0, 0), head=(10, 0, 2 * s))
    A.clip('ready', [(i * 1.5 / 8, ready_pose(i / 8)) for i in range(9)], loop=True)

    # ------------------------------------------------------------ locomotion (in place; the game moves the root)
    def run_pose(ph):   # ph: 0 = right foot planted forward, 0.5 = left
        s = math.sin(ph * 2 * math.pi); c = math.cos(ph * 2 * math.pi)
        lift_r = max(0, -c); lift_l = max(0, c)
        # v1.0: pelvis twists with the stride (thighs counter-twist), higher knee drive, toe push-off, more bounce
        return {'hips_loc': (0, 0.02, -0.042 + 0.032 * abs(c)), 'hips': (0, 0, 7 * s),
                'thigh.R': (8 + 38 * s + 30 * lift_r, -3, -7 * s), 'thigh.L': (8 - 38 * s + 30 * lift_l, 3, -7 * s),
                'shin.R': (-20 - 95 * lift_r, 0, 0), 'shin.L': (-20 - 95 * lift_l, 0, 0),
                'foot.R': (10 + 12 * lift_r - 22 * max(0, -s), 0, 0), 'foot.L': (10 + 12 * lift_l - 22 * max(0, s), 0, 0),
                'spine': (-16, 0, 4 * s), 'chest': (-4, 0, -13 * s), 'head': (15, 0, 5 * s),
                'upperarm.R': (24 - 36 * s, 24, 0), 'forearm.R': (58 + 16 * max(0, s), 0, 0),   # paddle carried low, pumps
                'upperarm.L': (30 + 46 * s, -20, 0), 'forearm.L': (90, 0, 0)}
    A.clip('run', [(i * 0.66 / 8, run_pose(i / 8)) for i in range(9)], loop=True)

    def back_pose(ph):
        s = math.sin(ph * 2 * math.pi); c = math.cos(ph * 2 * math.pi)
        lift_r = max(0, -c); lift_l = max(0, c)
        return {'hips_loc': (0, -0.02, -0.06 + 0.015 * abs(c)),
                'thigh.R': (18 - 22 * s + 14 * lift_r, -6, 0), 'thigh.L': (18 + 22 * s + 14 * lift_l, 6, 0),
                'shin.R': (-35 - 45 * lift_r, 0, 0), 'shin.L': (-35 - 45 * lift_l, 0, 0),
                'foot.R': (15, 0, 0), 'foot.L': (15, 0, 0),
                'spine': (-6, 0, 0), 'chest': (-4, 0, -6 * s), 'head': (8, 0, 0),
                'upperarm.R': (38, 22, 0), 'forearm.R': (65, 0, 0), 'upperarm.L': (30 - 15 * s, -22, 0), 'forearm.L': (70, 0, 0)}
    A.clip('backpedal', [(i * 0.6 / 8, back_pose(i / 8)) for i in range(9)], loop=True)

    def shuffle_pose(ph):   # side shuffle: push apart, spring, feet click together (v0.8: wider + springier)
        c = math.cos(ph * 2 * math.pi)
        spread = 0.5 + 0.5 * c; hop = max(0, -c) ** 0.7
        return over(READY, hips_loc=(0, -0.02, -0.11 + 0.05 * hop),
                    thigh_R=(34 + 10 * hop, -4 - 26 * spread, 0), thigh_L=(34 + 10 * hop, 4 + 26 * spread, 0),
                    shin_R=(-60 - 22 * hop, 0, 0), shin_L=(-60 - 22 * hop, 0, 0),
                    foot_R=(24 + 10 * hop, 6 * spread, 0), foot_L=(24 + 10 * hop, -6 * spread, 0),
                    spine=(-14, 0, 0), chest=(-7, 0, 0))
    A.clip('shuffle', [(i * 0.5 / 8, shuffle_pose(i / 8)) for i in range(9)], loop=True)

    # v0.9.2: walk (slow moves + walking back between points), crossover sidestep (fast lateral run), pre-serve wait
    def walk_pose(ph):
        s = math.sin(ph * 2 * math.pi); c = math.cos(ph * 2 * math.pi)
        lift_r = max(0, -c); lift_l = max(0, c)
        return {'hips_loc': (0, 0.0, -0.025 + 0.012 * abs(c)),
                'thigh.R': (4 + 22 * s + 14 * lift_r, -3, 0), 'thigh.L': (4 - 22 * s + 14 * lift_l, 3, 0),
                'shin.R': (-8 - 42 * lift_r, 0, 0), 'shin.L': (-8 - 42 * lift_l, 0, 0),
                'foot.R': (4 + 12 * lift_r - 6 * max(0, s), 0, 0), 'foot.L': (4 + 12 * lift_l - 6 * max(0, -s), 0, 0),
                'spine': (-4, 0, 3 * s), 'chest': (-2, 0, -5 * s), 'head': (5, 0, 2 * s),
                'upperarm.R': (16 - 14 * s, 22, 0), 'forearm.R': (40, 0, 0),
                'upperarm.L': (12 + 18 * s, -22, 0), 'forearm.L': (30, 0, 0)}
    A.clip('walk', [(i * 1.0 / 8, walk_pose(i / 8)) for i in range(9)], loop=True)

    def cross_pose(ph):   # moving to the athlete's right: the left leg crosses in front, hips open, chest stays square
        s = math.sin(ph * 2 * math.pi); c = math.cos(ph * 2 * math.pi)
        lift_r = max(0, -c); lift_l = max(0, c)
        return over(READY, hips_loc=(0.02 * s, -0.02, -0.07 + 0.03 * abs(s)),
                    thigh_R=(24 + 18 * lift_r, -14 - 12 * max(0, s), 0), thigh_L=(30 + 22 * lift_l, 2 + 22 * max(0, -s), 0),
                    shin_R=(-44 - 40 * lift_r, 0, 0), shin_L=(-44 - 40 * lift_l, 0, 0),
                    foot_R=(20, 0, 0), foot_L=(20, 0, 0), spine=(-14, 0, -10), chest=(-6, 0, 12), head=(10, 0, -8))
    A.clip('crossover', [(i * 0.56 / 8, cross_pose(i / 8)) for i in range(9)], loop=True)
    A.clip('crossover_l', [(i * 0.56 / 8, mirror_pose(cross_pose(i / 8))) for i in range(9)], loop=True)

    swait = over(IDLE, hips_loc=(0.01, 0.0, -0.03), spine=(-6, 0, -6), chest=(-4, 0, -4), head=(8, 0, 6),
                 thigh_R=(6, -6, 0), shin_R=(-14, 0, 0), thigh_L=(14, 8, 0), shin_L=(-18, 0, 0),
                 upperarm_L=(34, 8, 0), forearm_L=(70, 0, 0))
    A.clip('serve_wait', [(0, swait), (0.8, over(swait, hips_loc=(-0.01, 0.0, -0.035), chest=(-5, 0, -2))), (1.6, swait)], loop=True)

    # ------------------------------------------------------------ strokes (contact time noted)
    # v1.0 strokes (snappy arcade timing on real pickleball mechanics). The right arm is IK-driven by the paddle
    # in game, so these poses carry the body: hips turn first (thighs counter-turn so the feet stay planted),
    # shoulders follow (X-factor), weight moves back -> forward, the back heel pivots, the free arm balances.
    turnF = over(READY, hips=(0, 0, -12), thigh_R=(24, -9, 12), thigh_L=(28, 9, 12), spine=(-12, 0, -14), chest=(-8, 0, -28),
                 hips_loc=(0.028, -0.02, -0.085), shin_R=(-52, 0, 0), shin_L=(-44, 0, 0),
                 upperarm_L=(62, -30, 0), forearm_L=(30, 0, 0), head=(12, 0, 24))
    coil = over(turnF, hips=(0, 0, -20), thigh_R=(22, -10, 20), thigh_L=(32, 8, 20), spine=(-13, 0, -18), chest=(-8, 0, -40),
                hips_loc=(0.04, -0.03, -0.1), shin_R=(-60, 0, 0), shin_L=(-42, 0, 0), upperarm_L=(76, -36, 0), forearm_L=(32, 0, 0),
                head=(12, 0, 32))
    hitF = over(READY, hips=(0, 0, 14), thigh_R=(10, -10, -14), thigh_L=(42, 8, -14), spine=(-15, 0, 6), chest=(-12, 0, 12),
                hips_loc=(-0.025, 0.02, -0.095), shin_R=(-40, 0, 0), shin_L=(-52, 0, 0), foot_R=(-12, 0, 0),
                upperarm_L=(36, -6, 0), forearm_L=(86, 0, 0), head=(14, 0, 10))
    driveF = over(hitF, hips=(0, 0, 24), thigh_R=(4, -8, -24), thigh_L=(38, 6, -24), spine=(-11, 0, 16), chest=(-8, 0, 36),
                  hips_loc=(-0.04, 0.03, -0.08), shin_R=(-34, 0, 0), foot_R=(-22, 0, 0), upperarm_L=(14, 16, 0), forearm_L=(112, 0, 0),
                  head=(10, 0, -6))
    finF = over(driveF, chest=(-6, 0, 48), spine=(-9, 0, 20), hips=(0, 0, 26), hips_loc=(-0.045, 0.03, -0.072), head=(8, 0, -14))
    hopF = over(READY, hips_loc=(-0.01, 0.0, -0.06), chest=(-7, 0, 14), spine=(-11, 0, 6), shin_R=(-40, 0, 0), shin_L=(-40, 0, 0))
    A.clip('forehand', [(0, READY), (0.1, turnF), (0.17, coil), (0.27, hitF), (0.35, driveF), (0.48, finF), (0.66, hopF), (0.85, READY)], contact=0.27)
    def zone(p, kind):
        """Height variant of a stroke pose: 'low' = deep knees + forward fold, 'high' = tall, chest up."""
        q = dict(p)
        add = lambda k, d: q.__setitem__(k, tuple(x + y for x, y in zip(q.get(k, (0, 0, 0)), d)))
        if kind == 'low':
            q['hips_loc'] = tuple(x + y for x, y in zip(q.get('hips_loc', (0, 0, 0)), (0, 0.02, -0.1)))
            add('thigh.R', (22, 0, 0)); add('thigh.L', (22, 0, 0)); add('shin.R', (-38, 0, 0)); add('shin.L', (-38, 0, 0))
            add('foot.R', (16, 0, 0)); add('foot.L', (16, 0, 0)); add('spine', (-16, 0, 0)); add('chest', (-6, 0, 0)); add('head', (14, 0, 0))
        else:
            q['hips_loc'] = tuple(x + y for x, y in zip(q.get('hips_loc', (0, 0, 0)), (0, -0.01, 0.05)))
            add('thigh.R', (-14, 0, 0)); add('thigh.L', (-14, 0, 0)); add('shin.R', (24, 0, 0)); add('shin.L', (24, 0, 0))
            add('foot.R', (-10, 0, 0)); add('foot.L', (-10, 0, 0)); add('spine', (12, 0, 0)); add('chest', (8, 0, 0)); add('head', (16, 0, 0))
        return q
    for kind in ('low', 'high'):
        A.clip('forehand_' + kind, [(0, zone(READY, kind)), (0.1, zone(turnF, kind)), (0.17, zone(coil, kind)), (0.27, zone(hitF, kind)),
                                    (0.35, zone(driveF, kind)), (0.48, zone(finF, kind)), (0.66, hopF), (0.85, READY)], contact=0.27)

    turnB = over(READY, hips=(0, 0, 12), thigh_R=(28, -9, -12), thigh_L=(24, 9, -12), spine=(-12, 0, 14), chest=(-8, 0, 30),
                 hips_loc=(-0.028, -0.02, -0.085), shin_R=(-44, 0, 0), shin_L=(-52, 0, 0),
                 upperarm_L=(50, -8, 0), forearm_L=(80, 0, 0), head=(12, 0, -24))
    bcoil = over(turnB, hips=(0, 0, 20), thigh_R=(32, -8, -20), thigh_L=(22, 10, -20), spine=(-13, 0, 18), chest=(-8, 0, 42),
                 hips_loc=(-0.04, -0.03, -0.1), shin_R=(-42, 0, 0), shin_L=(-60, 0, 0), upperarm_L=(56, -4, 0), forearm_L=(88, 0, 0),
                 head=(12, 0, -32))
    hitB = over(READY, hips=(0, 0, -12), thigh_R=(42, -8, 12), thigh_L=(10, 10, 12), spine=(-15, 0, -6), chest=(-12, 0, -10),
                hips_loc=(0.025, 0.02, -0.095), shin_R=(-52, 0, 0), shin_L=(-40, 0, 0), foot_L=(-12, 0, 0),
                upperarm_L=(4, 6, 0), forearm_L=(34, 0, 0), head=(14, 0, -10))
    driveB = over(hitB, hips=(0, 0, -20), thigh_R=(38, -6, 20), thigh_L=(4, 8, 20), spine=(-11, 0, -14), chest=(-8, 0, -34),
                  hips_loc=(0.04, 0.03, -0.08), foot_L=(-20, 0, 0), upperarm_L=(-18, 24, 0), forearm_L=(26, 0, 0), head=(10, 0, 6))
    finB = over(driveB, chest=(-6, 0, -44), spine=(-9, 0, -18), hips=(0, 0, -22), hips_loc=(0.045, 0.03, -0.072), head=(8, 0, 12))
    hopB = over(READY, hips_loc=(0.01, 0.0, -0.06), chest=(-7, 0, -12), spine=(-11, 0, -6), shin_R=(-40, 0, 0), shin_L=(-40, 0, 0))
    A.clip('backhand', [(0, READY), (0.1, turnB), (0.17, bcoil), (0.27, hitB), (0.35, driveB), (0.48, finB), (0.66, hopB), (0.85, READY)], contact=0.27)
    for kind in ('low', 'high'):
        A.clip('backhand_' + kind, [(0, zone(READY, kind)), (0.1, zone(turnB, kind)), (0.17, zone(bcoil, kind)), (0.27, zone(hitB, kind)),
                                    (0.35, zone(driveB, kind)), (0.48, zone(finB, kind)), (0.66, hopB), (0.85, READY)], contact=0.27)

    oprep = over(READY, chest=(12, 0, -32), spine=(6, 0, -12), hips_loc=(0.03, -0.06, -0.04),
                 thigh_R=(4, -10, 0), shin_R=(-20, 0, 0), thigh_L=(30, 6, 0), shin_L=(-20, 0, 0),
                 upperarm_L=(155, -10, 0), forearm_L=(10, 0, 0), head=(30, 0, 20))
    ohit = over(READY, chest=(-18, 0, 12), spine=(-14, 0, 6), hips_loc=(-0.02, 0.02, -0.06),
                thigh_R=(10, -8, 0), shin_R=(-30, 0, 0), thigh_L=(36, 6, 0), shin_L=(-36, 0, 0),
                upperarm_L=(72, 2, 0), forearm_L=(70, 0, 0), head=(24, 0, 0))
    ofin = over(READY, chest=(-28, 0, 30), spine=(-20, 0, 14), hips_loc=(-0.04, 0.04, -0.1),
                thigh_R=(8, -8, 0), shin_R=(-45, 0, 0), thigh_L=(45, 6, 0), shin_L=(-55, 0, 0),
                upperarm_L=(10, 25, 0), forearm_L=(110, 0, 0), head=(5, 0, -8))
    oload = over(oprep, hips=(0, 0, -22), thigh_R=(8, -10, 22), thigh_L=(30, 6, 22), chest=(16, 0, -40), spine=(8, 0, -16), hips_loc=(0.04, -0.07, -0.06))
    A.clip('overhead', [(0, READY), (0.1, over(oprep, upperarm_L=(112, -14, 0), forearm_L=(36, 0, 0), chest=(6, 0, -24))), (0.2, oload), (0.3, over(ohit, hips=(0, 0, 16), thigh_R=(10, -8, -16), thigh_L=(36, 6, -16))),
                        (0.42, over(ofin, hips=(0, 0, 24))), (0.62, over(READY, hips_loc=(-0.01, 0.0, -0.07))), (0.9, READY)], contact=0.3)

    vprep = over(READY, hips=(0, 0, -8), thigh_R=(26, -7, 8), thigh_L=(26, 7, 8), chest=(-8, 0, -16), hips_loc=(0.01, -0.01, -0.085),
                 upperarm_L=(58, -26, 0), forearm_L=(52, 0, 0), head=(12, 0, 12))
    vhit = over(READY, hips=(0, 0, 6), thigh_R=(18, -7, -6), thigh_L=(44, 7, -6), chest=(-13, 0, 6), spine=(-15, 0, 2),
                hips_loc=(0, 0.04, -0.095), shin_L=(-56, 0, 0), foot_R=(-8, 0, 0), upperarm_L=(30, -10, 0), forearm_L=(86, 0, 0), head=(14, 0, 4))
    A.clip('volley', [(0, READY), (0.08, vprep), (0.16, vhit), (0.24, over(vhit, chest=(-12, 0, 11))), (0.36, over(vhit, chest=(-10, 0, 8), hips_loc=(0, 0.02, -0.09))),
                      (0.55, READY)], contact=0.16)
    bvprep = over(READY, hips=(0, 0, 8), thigh_R=(26, -7, -8), thigh_L=(26, 7, -8), chest=(-8, 0, 18), hips_loc=(-0.01, -0.01, -0.085),
                  upperarm_L=(52, -10, 0), forearm_L=(72, 0, 0), head=(12, 0, -12))
    bvhit = over(READY, hips=(0, 0, -6), thigh_R=(44, -7, 6), thigh_L=(18, 7, 6), chest=(-13, 0, -6), spine=(-15, 0, -2),
                 hips_loc=(0, 0.04, -0.095), shin_R=(-56, 0, 0), foot_L=(-8, 0, 0), upperarm_L=(10, 10, 0), forearm_L=(40, 0, 0), head=(14, 0, -4))
    A.clip('volley_bh', [(0, READY), (0.08, bvprep), (0.16, bvhit), (0.24, over(bvhit, chest=(-12, 0, -11))), (0.36, over(bvhit, chest=(-10, 0, -8), hips_loc=(0, 0.02, -0.09))),
                         (0.55, READY)], contact=0.16)

    low = over(READY, hips_loc=(0, 0.02, -0.2), thigh_R=(58, -10, 0), thigh_L=(58, 10, 0),
               shin_R=(-95, 0, 0), shin_L=(-95, 0, 0), foot_R=(38, 0, 0), foot_L=(38, 0, 0),
               spine=(-26, 0, 0), chest=(-10, 0, -6), head=(26, 0, 0), upperarm_L=(45, -30, 0), forearm_L=(45, 0, 0))
    A.clip('dink', [(0, READY), (0.15, low), (0.25, over(low, chest=(-12, 0, 6))), (0.45, over(low, chest=(-10, 0, 8))), (0.75, READY)], contact=0.25)

    sprep = over(IDLE, hips_loc=(0.02, -0.05, -0.05), chest=(-6, 0, -22), spine=(-6, 0, -8),
                 thigh_R=(4, -8, 0), shin_R=(-22, 0, 0), thigh_L=(20, 8, 0), shin_L=(-15, 0, 0),
                 upperarm_L=(70, -4, 0), forearm_L=(20, 0, 0), head=(14, 0, 10))
    shit = over(sprep, hips_loc=(-0.01, 0.04, -0.06), chest=(-12, 0, 8), spine=(-10, 0, 3),
                thigh_R=(-6, -8, 0), shin_R=(-30, 0, 0), thigh_L=(30, 8, 0), shin_L=(-25, 0, 0),
                upperarm_L=(35, -10, 0), forearm_L=(60, 0, 0), head=(16, 0, 0))
    sfin = over(shit, chest=(-6, 0, 24), spine=(-6, 0, 10), hips_loc=(-0.02, 0.07, -0.04),
                thigh_R=(10, -6, 0), shin_R=(-45, 0, 0), foot_R=(-15, 0, 0), upperarm_L=(20, 15, 0), forearm_L=(95, 0, 0))
    A.clip('serve', [(0, sprep), (0.16, sprep), (0.32, shit), (0.55, sfin), (0.95, READY)], contact=0.32)

    lunge = over(READY, hips_loc=(0.14, 0.02, -0.17), spine=(-22, 16, -8), chest=(-8, 6, -10),
                 thigh_R=(40, -32, 0), shin_R=(-70, 0, 0), foot_R=(30, 0, 0),
                 thigh_L=(5, 26, 0), shin_L=(-15, 0, 0), foot_L=(5, 0, 0),
                 upperarm_L=(26, 34, 0), forearm_L=(24, 0, 0), head=(20, -8, 12))
    A.clip('lunge', [(0, READY), (0.18, lunge), (0.3, over(lunge, chest=(-10, 6, 8))), (0.6, lunge), (1.0, READY)], contact=0.3)
    A.clip('lunge_l', [(0, READY), (0.18, mirror_pose(lunge)), (0.3, mirror_pose(over(lunge, chest=(-10, 6, 8)))),
                       (0.6, mirror_pose(lunge)), (1.0, READY)], contact=0.3)

    # ------------------------------------------------------------ v1.8.9 dives
    # A layout dive for a ball out of reach: load onto the near leg (0.12), push off and fly nearly flat with the
    # paddle arm reaching (contact 0.3), land on the side and slide (0.55), stay down (to 1.0), roll back onto the
    # knees and stand up (1.5). 'dive' goes to the athlete's right (forehand), 'dive_l' to the left (backhand).
    # In game the sim slides the body (root) along the dive; the clip keeps the pelvis over the root, so it rolls,
    # drops and rises. The paddle arm is IK-driven until the swing ends, then follows these keys.
    # The pelvis height is fitted per frame so the body lies ON the court (see Animator.clip ground=).
    def dive_keys(s):
        M = (lambda p: p) if s > 0 else mirror_pose   # applied once, after every pose is built
        load = (over(READY, hips_loc=(0.10, 0.0, -0.17), hips=(0, 8, 0), spine=(-20, 10, -10), chest=(-8, 6, -12),
                      thigh_R=(42, -34, 0), shin_R=(-78, 0, 0), foot_R=(32, 0, 0), thigh_L=(14, 22, 0), shin_L=(-34, 0, 0),
                      foot_L=(12, 0, 0), head=(16, -10, 12)))
        fly = (over(READY, hips_loc=(0.0, 0.0, -0.50), hips=(-8, 62, 0), spine=(-6, 8, 0), chest=(-4, 6, 0), neck=(4, -10, 0),
                     head=(12, -34, 0), thigh_R=(4, -6, 0), shin_R=(-12, 0, 0), foot_R=(-25, 0, 0),
                     thigh_L=(-8, 16, 0), shin_L=(-22, 0, 0), foot_L=(-25, 0, 0)))
        down = (over(fly, hips_loc=(0.0, 0.0, -0.80), hips=(-12, 80, 0), spine=(-4, 6, 0), chest=(-2, 4, 0), neck=(6, -14, 0),
                      head=(16, -44, 0), thigh_R=(14, -4, 0), shin_R=(-32, 0, 0), thigh_L=(6, 10, 0), shin_L=(-40, 0, 0),
                      foot_R=(-10, 0, 0), foot_L=(-10, 0, 0)))
        rest = (over(down, head=(22, -40, 0), neck=(8, -12, 0), thigh_R=(22, -4, 0), shin_R=(-48, 0, 0)))
        push = (over(READY, hips_loc=(0.0, 0.02, -0.62), hips=(-14, 46, 0), spine=(-14, 6, 0), chest=(-8, 4, 0), head=(18, -20, 0),
                      thigh_R=(78, -8, 0), shin_R=(-125, 0, 0), foot_R=(30, 0, 0), thigh_L=(64, 16, 0), shin_L=(-112, 0, 0),
                      foot_L=(28, 0, 0)))
        kneel = (over(READY, hips_loc=(0.0, 0.0, -0.34), hips=(-6, 12, 0), spine=(-18, 4, 0), chest=(-8, 2, 0), head=(12, -6, 0),
                       thigh_R=(60, -10, 0), shin_R=(-100, 0, 0), foot_R=(34, 0, 0), thigh_L=(50, 10, 0), shin_L=(-88, 0, 0),
                       foot_L=(30, 0, 0)))
        # arms (the paddle stays in the right hand, so they are not mirrored): the paddle arm reaches past the head
        # toward the ball, the free arm reaches for the court to break the fall
        if s > 0:
            arms = {'load': {'upperarm.R': (40, -30, 0), 'forearm.R': (40, 0, 0), 'upperarm.L': (30, 30, 0), 'forearm.L': (50, 0, 0)},
                    'fly': {'upperarm.R': (30, -118, 0), 'forearm.R': (14, 0, 0), 'upperarm.L': (62, -6, 0), 'forearm.L': (40, 0, 0)},
                    'down': {'upperarm.R': (26, -124, 0), 'forearm.R': (16, 0, 0), 'upperarm.L': (70, -14, 0), 'forearm.L': (64, 0, 0)},
                    'push': {'upperarm.R': (50, -40, 0), 'forearm.R': (50, 0, 0), 'upperarm.L': (56, -16, 0), 'forearm.L': (20, 0, 0)},
                    'kneel': {'upperarm.R': (40, 0, 0), 'forearm.R': (60, 0, 0), 'upperarm.L': (34, -14, 0), 'forearm.L': (40, 0, 0)}}
        else:
            arms = {'load': {'upperarm.R': (52, 20, 0), 'forearm.R': (70, 0, 0), 'upperarm.L': (30, -40, 0), 'forearm.L': (40, 0, 0)},
                    'fly': {'upperarm.R': (128, 12, 0), 'forearm.R': (16, 0, 0), 'upperarm.L': (30, 100, 0), 'forearm.L': (14, 0, 0)},
                    'down': {'upperarm.R': (138, 8, 0), 'forearm.R': (20, 0, 0), 'upperarm.L': (26, 124, 0), 'forearm.L': (16, 0, 0)},
                    'push': {'upperarm.R': (50, 30, 0), 'forearm.R': (60, 0, 0), 'upperarm.L': (56, 30, 0), 'forearm.L': (20, 0, 0)},
                    'kneel': {'upperarm.R': (40, 22, 0), 'forearm.R': (62, 0, 0), 'upperarm.L': (34, -10, 0), 'forearm.L': (40, 0, 0)}}
        # v2.12 (owner: smoother fall, landing and getting up): in-between poses so nothing snaps - a push-off extension,
        # a descent with the free hand reaching for the court, a forearm-and-hip touchdown, the slide settling, a roll
        # onto the front, hands and knees, one knee, a half-rise
        push2 = (over(load, hips_loc=(0.05, 0.0, -0.3), hips=(-4, 32, 0), spine=(-12, 8, -4), chest=(-6, 6, -6), head=(14, -22, 6),
                       thigh_R=(14, -22, 0), shin_R=(-26, 0, 0), foot_R=(-8, 0, 0), thigh_L=(4, 20, 0), shin_L=(-30, 0, 0), foot_L=(-10, 0, 0)))
        descend = (over(fly, hips_loc=(0.0, 0.0, -0.62), hips=(-10, 70, 0), neck=(6, -12, 0), head=(16, -38, 0),
                         thigh_R=(8, -6, 0), shin_R=(-18, 0, 0), thigh_L=(-2, 14, 0), shin_L=(-28, 0, 0)))
        touch = (over(down, hips_loc=(0.0, 0.0, -0.74), hips=(-12, 76, 0), thigh_R=(10, -4, 0), shin_R=(-24, 0, 0),
                       thigh_L=(2, 12, 0), shin_L=(-34, 0, 0)))
        settle = (over(down, head=(19, -42, 0), neck=(7, -13, 0), thigh_R=(18, -4, 0), shin_R=(-40, 0, 0)))
        roll = (over(READY, hips_loc=(0.0, 0.01, -0.70), hips=(-14, 62, 0), spine=(-10, 6, 0), chest=(-6, 4, 0), head=(18, -30, 0),
                      thigh_R=(50, -6, 0), shin_R=(-92, 0, 0), foot_R=(20, 0, 0), thigh_L=(40, 12, 0), shin_L=(-82, 0, 0), foot_L=(18, 0, 0)))
        rise = (over(READY, hips_loc=(0.0, 0.0, -0.16), hips=(-4, 6, 0), spine=(-14, 2, 0), chest=(-6, 0, 0), head=(10, -4, 0),
                      thigh_R=(36, -8, 0), shin_R=(-60, 0, 0), foot_R=(20, 0, 0), thigh_L=(30, 8, 0), shin_L=(-50, 0, 0), foot_L=(18, 0, 0)))
        mix = lambda a, b, k: {n: tuple(a[n][i] * (1 - k) + b[n][i] * k for i in range(3)) for n in a}
        arms['push2'] = mix(arms['load'], arms['fly'], 0.55); arms['descend'] = mix(arms['fly'], arms['down'], 0.45)
        arms['touch'] = mix(arms['fly'], arms['down'], 0.85); arms['roll'] = mix(arms['down'], arms['push'], 0.5)
        arms['rise'] = {n: tuple(v * 0.55 for v in arms['kneel'][n]) for n in arms['kneel']}
        load, push2, fly, descend, touch, down, settle, rest, roll, push, kneel, rise = (
            M(p) for p in (load, push2, fly, descend, touch, down, settle, rest, roll, push, kneel, rise))
        load.update(arms['load']); push2.update(arms['push2']); fly.update(arms['fly']); descend.update(arms['descend'])
        touch.update(arms['touch']); down.update(arms['down']); settle.update(arms['down']); rest.update(arms['down'])
        roll.update(arms['roll']); push.update(arms['push']); kneel.update(arms['kneel']); rise.update(arms['rise'])
        return [(0, READY), (0.12, load), (0.22, push2), (0.3, fly), (0.38, descend), (0.46, touch), (0.55, down), (0.78, settle),
                (1.0, rest), (1.12, roll), (1.24, push), (1.34, kneel), (1.43, rise), (1.5, READY)]
    # ground window: the body eases onto the court from the touchdown (0.40 .. 0.50) and leaves it with the push-up (1.14 .. 1.3)
    dive_ground = lambda t: smooth01_py((t - 0.40) / 0.10) * (1 - smooth01_py((t - 1.14) / 0.16))
    A.clip('dive', dive_keys(1), contact=0.3, ground=dive_ground)
    A.clip('dive_l', dive_keys(-1), contact=0.3, ground=dive_ground)

    # ------------------------------------------------------------ v1.9.0 turn and run (crossing the court)
    # After a second of hard sideways running toward a ball the athlete stops shuffling / crossing over, turns its
    # hips toward where it's going and runs: 'side_run' / 'side_run_l' (the run cycle with the pelvis turned ~82 deg,
    # the chest and head turned back toward the net), entered through 'turn_r' / 'turn_l' (pivot on the near foot,
    # cross over, drive) and left through 'plant_r' / 'plant_l' (brake on the outside leg, turn back square).
    # Arms are never mirrored: the paddle stays in the right hand.
    ARMS = ('upperarm.R', 'forearm.R', 'upperarm.L', 'forearm.L')
    def leftward(p, src):   # mirrored body, the source pose's own arms
        q = mirror_pose(p)
        for k in ARMS:
            if k in src: q[k] = src[k]
        return q

    def side_run_pose(ph):
        p = run_pose(ph); s = math.sin(ph * 2 * math.pi)
        p['hips'] = (0, 0, -82 + 7 * s)
        p['spine'] = (-16, 0, 8 + 4 * s); p['chest'] = (-4, 0, 14 - 13 * s); p['head'] = (12, 0, 34 + 5 * s)
        return p
    A.clip('side_run', [(i * 0.66 / 8, side_run_pose(i / 8)) for i in range(9)], loop=True)
    A.clip('side_run_l', [(i * 0.66 / 8, leftward(side_run_pose(i / 8), side_run_pose(i / 8))) for i in range(9)], loop=True)

    pivot = over(READY, hips=(0, 0, -34), hips_loc=(0.03, 0.0, -0.1), thigh_R=(30, -12, 22), shin_R=(-58, 0, 0), foot_R=(24, 0, 0),
                 thigh_L=(14, 8, -6), shin_L=(-36, 0, 0), foot_L=(-8, 0, 0), spine=(-15, 0, 10), chest=(-7, 0, 14), head=(10, 0, 24),
                 upperarm_L=(46, -24, 0), forearm_L=(84, 0, 0))
    drive = over(READY, hips=(0, 0, -66), hips_loc=(0.0, 0.02, -0.07), thigh_R=(-12, -4, 0), shin_R=(-28, 0, 0), foot_R=(-18, 0, 0),
                 thigh_L=(56, 4, 0), shin_L=(-92, 0, 0), foot_L=(14, 0, 0), spine=(-18, 0, 6), chest=(-6, 0, 14), head=(14, 0, 30),
                 upperarm_R=(30, 24, 0), forearm_R=(62, 0, 0), upperarm_L=(58, -20, 0), forearm_L=(90, 0, 0))
    turn_keys = [(0, READY), (0.1, pivot), (0.2, drive), (0.32, side_run_pose(0))]
    A.clip('turn_r', turn_keys)
    A.clip('turn_l', [(t, leftward(p, p)) for t, p in turn_keys])

    brake = over(READY, hips=(0, 0, -48), hips_loc=(0.06, -0.02, -0.15), thigh_R=(40, -24, 14), shin_R=(-72, 0, 0), foot_R=(26, 0, 0),
                 thigh_L=(22, 14, 8), shin_L=(-44, 0, 0), foot_L=(10, 0, 0), spine=(-18, 0, 10), chest=(-8, 0, 18), head=(12, 0, 26),
                 upperarm_L=(40, -26, 0), forearm_L=(70, 0, 0))
    square = over(READY, hips=(0, 0, -14), hips_loc=(0.03, -0.02, -0.11), thigh_R=(30, -14, 6), shin_R=(-56, 0, 0),
                  thigh_L=(28, 9, 6), shin_L=(-50, 0, 0), spine=(-14, 0, 4), chest=(-7, 0, 6), head=(10, 0, 8))
    plant_keys = [(0, side_run_pose(0.5)), (0.13, brake), (0.26, square), (0.42, READY)]
    A.clip('plant_r', plant_keys)
    A.clip('plant_l', [(t, leftward(p, p)) for t, p in plant_keys])

    # ------------------------------------------------------------ v1.9.0 strokes on the run (contact 0.27)
    # A forehand hit while running to the right: still striding at the wind-up (shoulders already sideways), plant
    # the right foot open, hips fire square at contact while the left leg swings through, then the momentum carries
    # the left leg across and a recovery step brings the athlete back to ready. 'run_bh' is its mirror running left.
    rf0 = side_run_pose(0)
    rfwind = over(READY, hips=(0, 0, -68), hips_loc=(0.0, 0.0, -0.06), thigh_L=(45, 3, 0), shin_L=(-62, 0, 0), foot_L=(10, 0, 0),
                  thigh_R=(-14, -3, 0), shin_R=(-42, 0, 0), foot_R=(-16, 0, 0), spine=(-14, 0, -4), chest=(-8, 0, -16), head=(12, 0, 46),
                  upperarm_L=(62, -30, 0), forearm_L=(30, 0, 0))
    rfplant = over(READY, hips=(0, 0, -36), hips_loc=(0.03, 0.02, -0.12), thigh_R=(34, -14, 0), shin_R=(-64, 0, 0), foot_R=(24, 0, 0),
                   thigh_L=(10, 8, 0), shin_L=(-32, 0, 0), foot_L=(-6, 0, 0), spine=(-15, 0, -8), chest=(-10, 0, -24), head=(14, 0, 36),
                   upperarm_L=(72, -34, 0), forearm_L=(32, 0, 0))
    rfhit = over(READY, hips=(0, 0, -14), hips_loc=(0.0, 0.03, -0.11), thigh_R=(24, -12, 0), shin_R=(-54, 0, 0), foot_R=(12, 0, 0),
                 thigh_L=(32, 10, 0), shin_L=(-72, 0, 0), foot_L=(6, 0, 0), spine=(-15, 0, 4), chest=(-12, 0, 12), head=(14, 0, 14),
                 upperarm_L=(36, -6, 0), forearm_L=(86, 0, 0))
    rffin = over(READY, hips=(0, 0, 6), hips_loc=(-0.02, 0.03, -0.09), thigh_L=(50, -10, 0), shin_L=(-60, 0, 0), foot_L=(10, 0, 0),
                 thigh_R=(2, -10, 0), shin_R=(-30, 0, 0), foot_R=(-20, 0, 0), spine=(-11, 0, 16), chest=(-8, 0, 40), head=(10, 0, -4),
                 upperarm_L=(14, 16, 0), forearm_L=(112, 0, 0))
    rfrec = over(READY, hips=(0, 0, -8), hips_loc=(0.0, 0.0, -0.09), thigh_L=(26, 10, 0), shin_L=(-46, 0, 0),
                 thigh_R=(30, -12, 0), shin_R=(-54, 0, 0), spine=(-12, 0, 8), chest=(-7, 0, 18), head=(10, 0, 4))
    run_fh = [(0, rf0), (0.1, rfwind), (0.2, rfplant), (0.27, rfhit), (0.36, rffin), (0.5, rfrec), (0.68, hopF), (0.85, READY)]
    A.clip('run_fh', run_fh, contact=0.27)
    bh_arms = [{}, {'upperarm.L': (50, -8, 0), 'forearm.L': (80, 0, 0)}, {'upperarm.L': (56, -4, 0), 'forearm.L': (88, 0, 0)},
               {'upperarm.L': (4, 6, 0), 'forearm.L': (34, 0, 0)}, {'upperarm.L': (-18, 24, 0), 'forearm.L': (26, 0, 0)},
               {'upperarm.L': (30, -20, 0), 'forearm.L': (60, 0, 0)}, {}, {}]
    run_bh = []
    for (t, p), arms in zip(run_fh, bh_arms):
        q = leftward(p, READY if t > 0 else p)
        q.update(arms); run_bh.append((t, q))
    A.clip('run_bh', run_bh, contact=0.27)

    # ------------------------------------------------------------ reactions
    pump_up = over(IDLE, hips_loc=(0, 0, 0.0), chest=(8, 0, 0), head=(18, 0, 0), neck=(4, 0, 0),
                   upperarm_L=(150, 15, 0), forearm_L=(70, 0, 0), thigh_L=(30, 6, 0), shin_L=(-50, 0, 0))
    pump_dn = over(IDLE, hips_loc=(0, 0, -0.08), chest=(-10, 0, 0), head=(4, 0, 0),
                   upperarm_L=(40, -10, 0), forearm_L=(130, 0, 0), thigh_R=(20, -6, 0), thigh_L=(20, 6, 0),
                   shin_R=(-40, 0, 0), shin_L=(-40, 0, 0))
    jump = over(pump_up, hips_loc=(0, 0, 0.1), thigh_R=(30, -6, 0), shin_R=(-60, 0, 0), foot_R=(-20, 0, 0), foot_L=(-15, 0, 0))
    # v0.8: a proper load -> jump with the paddle thrust overhead -> land -> two fist pumps -> paddle twirl down
    load = over(IDLE, hips_loc=(0, -0.02, -0.14), spine=(-18, 0, 0), chest=(-10, 0, 0), head=(0, 0, 0),
                thigh_R=(45, -6, 0), thigh_L=(45, 6, 0), shin_R=(-80, 0, 0), shin_L=(-80, 0, 0), foot_R=(32, 0, 0), foot_L=(32, 0, 0),
                upperarm_R=(-10, 30, 0), forearm_R=(40, 0, 0), upperarm_L=(-10, -30, 0), forearm_L=(40, 0, 0))
    leap = over(IDLE, hips_loc=(0, 0, 0.16), spine=(6, 0, 0), chest=(10, 0, 0), head=(22, 0, 0), neck=(6, 0, 0),
                thigh_R=(18, -8, 0), thigh_L=(52, 8, 0), shin_R=(-30, 0, 0), shin_L=(-95, 0, 0), foot_R=(-28, 0, 0), foot_L=(-10, 0, 0),
                upperarm_R=(165, 10, 0), forearm_R=(15, 0, 0), upperarm_L=(160, -10, 0), forearm_L=(20, 0, 0))
    land = over(load, hips_loc=(0, -0.01, -0.11), upperarm_R=(120, 15, 0), forearm_R=(40, 0, 0), upperarm_L=(60, -20, 0), forearm_L=(110, 0, 0))
    pump2 = over(pump_dn, upperarm_R=(25, 18, 0), forearm_R=(70, 0, 0), chest=(-14, 0, -12))
    A.clip('celebrate', [(0, IDLE), (0.18, load), (0.42, leap), (0.62, land), (0.85, pump_up), (1.02, pump2), (1.2, pump_up),
                         (1.38, pump2), (1.9, IDLE)])
    # v2.2 celebration choices (Customize -> Personality): a double-biceps flex, and a point to the sky + fist pump
    flex = over(IDLE, hips_loc=(0, 0, -0.03), spine=(4, 0, 0), chest=(10, 0, 0), head=(14, 0, 0), neck=(4, 0, 0),
                thigh_R=(6, -12, 0), thigh_L=(6, 12, 0), shin_R=(-10, 0, 0), shin_L=(-10, 0, 0),
                upperarm_R=(10, -72, 0), forearm_R=(118, 0, 0), upperarm_L=(10, 72, 0), forearm_L=(118, 0, 0))
    flex2 = over(flex, chest=(14, 0, 0), hips_loc=(0, 0, -0.05), upperarm_R=(14, -78, 0), upperarm_L=(14, 78, 0), forearm_R=(128, 0, 0), forearm_L=(128, 0, 0))
    A.clip('cel_flex', [(0, IDLE), (0.25, flex), (0.55, flex2), (0.8, flex), (1.05, flex2), (1.35, flex), (1.9, IDLE)])
    point = over(IDLE, hips_loc=(0, 0, 0.0), spine=(6, 0, 0), chest=(10, 0, -6), neck=(8, 0, 0), head=(30, 0, 0),
                 upperarm_L=(168, -6, 0), forearm_L=(6, 0, 0), upperarm_R=(10, 26, 0), forearm_R=(40, 0, 0),
                 thigh_L=(14, 6, 0), shin_L=(-20, 0, 0))
    pump = over(IDLE, hips_loc=(0, 0, -0.07), chest=(-12, 0, 10), spine=(-8, 0, 4), head=(4, 0, 0),
                upperarm_L=(50, -14, 0), forearm_L=(135, 0, 0), thigh_R=(20, -6, 0), thigh_L=(20, 6, 0), shin_R=(-38, 0, 0), shin_L=(-38, 0, 0))
    A.clip('cel_point', [(0, IDLE), (0.3, point), (0.85, point), (1.05, pump), (1.2, over(pump, upperarm_L=(62, -14, 0))), (1.35, pump), (1.85, IDLE)])

    slump = over(IDLE, hips_loc=(0, -0.02, -0.03), spine=(-8, 0, 0), chest=(-12, 0, 0), neck=(-12, 0, 0), head=(-22, 0, 0),
                 upperarm_L=(4, -26, 0), forearm_L=(25, 0, 0), upperarm_R=(6, 26, 0), forearm_R=(25, 0, 0))
    shake = over(slump, head=(-20, 0, 18))
    skyward = over(IDLE, hips_loc=(0, -0.01, -0.02), spine=(4, 0, 0), chest=(6, 0, 0), neck=(10, 0, 0), head=(26, 0, 0),
                   upperarm_L=(70, -40, 0), forearm_L=(120, 0, 0), upperarm_R=(10, 30, 0), forearm_R=(30, 0, 0))
    A.clip('disappoint', [(0, IDLE), (0.3, slump), (0.6, shake), (0.85, over(slump, head=(-20, 0, -18))), (1.05, slump),
                          (1.4, skyward), (1.65, skyward), (2.0, IDLE)])

    A.apply({})
    return CONTACT

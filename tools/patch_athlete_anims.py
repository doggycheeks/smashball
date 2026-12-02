#!/usr/bin/env python3
"""Replace some animation clips of assets/models/athlete.glb with the same-named clips of another glb (v2.12).

  python3 tools/patch_athlete_anims.py <clips.glb> dive dive_l        (needs: pip install pygltflib numpy)

<clips.glb> is an armature-only export of blender/athlete.blend after re-authoring clips with blender/pb_anims.py, e.g.
  OUTGLB=/tmp/clips.glb Blender --background blender/athlete.blend --python <script that runs pb_anims.build_all(rig)
  and exports the armature with export_animations=True>
Only the named animations change (their channels are matched to athlete.glb's nodes by bone name); the meshes, the
patches recorded in asset.extras.patched and every other clip stay exactly as they are - no full re-export (and no
re-run of tools/patch_athlete_glb.py) needed.
"""
import os, sys
import numpy as np
from pygltflib import Animation, AnimationChannel, AnimationChannelTarget, AnimationSampler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from patch_athlete_glb import Glb, PATH  # noqa: E402


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    src, dst, names = Glb(sys.argv[1]), Glb(PATH), sys.argv[2:]
    dnode = {n.name: i for i, n in enumerate(dst.g.nodes)}
    for name in names:
        sa = next((a for a in src.g.animations if a.name == name), None)
        if sa is None: sys.exit('no clip %r in %s' % (name, sys.argv[1]))
        samplers, channels, skipped = [], [], 0
        for ch in sa.channels:
            smp = sa.samplers[ch.sampler]; node = src.g.nodes[ch.target.node].name
            if node not in dnode: skipped += 1; continue
            inp = src.read(smp.input).astype(np.float32); out = src.read(smp.output).astype(np.float32)
            samplers.append(AnimationSampler(input=dst.add(inp, None, minmax=True), output=dst.add(out, None), interpolation=smp.interpolation))
            channels.append(AnimationChannel(sampler=len(samplers) - 1, target=AnimationChannelTarget(node=dnode[node], path=ch.target.path)))
        anim = Animation(name=name, samplers=samplers, channels=channels)
        idx = next((i for i, a in enumerate(dst.g.animations) if a.name == name), None)
        if idx is None: dst.g.animations.append(anim)
        else: dst.g.animations[idx] = anim
        print('%s: %d channels%s' % (name, len(channels), ' (%d skipped: no such node)' % skipped if skipped else ''))
    dst.save(PATH); print('wrote', PATH, os.path.getsize(PATH), 'bytes')


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
# Writes each crowded map's seats (the browser game's userData.crowd: Blender x, y, z per seat, from the StadiumData /
# WimCrowdData node extras) and its shirt palette as plain text for the Unreal crowd (DinkCrowd.cpp):
#   Content/DinkRaw/crowd_<map>.txt  = "palette n c1 c2 ..." (0xRRGGBB ints, may be empty) then "x y z" per seat.
#   python3 Tools/export_crowd.py        (generated files, not committed; import_assets.py runs it)
import json
import os
import struct

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'ue', 'models'))
OUT = os.path.normpath(os.path.join(HERE, '..', 'Content', 'DinkRaw'))


def run():
    done = []
    os.makedirs(OUT, exist_ok=True)
    for f in sorted(os.listdir(MODELS)):
        if not (f.startswith('map_') and f.endswith('.glb')):
            continue
        data = open(os.path.join(MODELS, f), 'rb').read()
        n = struct.unpack('<I', data[12:16])[0]
        js = json.loads(data[20:20 + n])
        for node in js.get('nodes', []):
            ex = node.get('extras') or {}
            if 'crowd' not in ex:
                continue
            seats = json.loads(ex['crowd'])
            pal = json.loads(ex['crowdPalette']) if ex.get('crowdPalette') else []
            mid = f[4:-4]
            with open(os.path.join(OUT, 'crowd_%s.txt' % mid), 'w') as fo:
                fo.write('palette %d %s\n' % (len(pal), ' '.join(str(int(c)) for c in pal)))
                for s in seats:
                    fo.write('%g %g %g\n' % (s[0], s[1], s[2]))
            done.append('%s %d' % (mid, len(seats)))
    return ', '.join(done)


if __name__ == '__main__':
    print(run())

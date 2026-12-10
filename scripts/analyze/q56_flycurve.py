"""Q56：翼角飞椽定位线（corner_flyrafter_curve）几何反推。

用法：python scripts/analyze/q56_flycurve.py

思路：与翼角线（corner_rafter_curve）同构，但起点来自**正身飞椽头**而非檐椽头。
本脚本不做任何假设性拟合，只输出候选量的逐组残差，供判定。
"""
import glob
import json
import math
import os

SAMPLES = 'docs/data/golden2/samples'


def load_refs(d):
    refs = {}
    for fn, c in d['calls'].items():
        for r in c['records']:
            refs.setdefault(r.get('ret_ref'), (r['seq'], fn, r['ret']))
        # 同一对象也会被多条记录引用，ret_ref 可能重复，保留最早
    return refs


def collect():
    rows = []
    for p in sorted(glob.glob(os.path.join(SAMPLES, '*.json'))):
        d = json.load(open(p, encoding='utf-8'))
        refs = load_refs(d)
        bmap = {b['aca_id']: b['bdata'] for b in (d.get('buildings') or {}).values()}
        for r in d['calls'].get('dataRafterCorner.getCornerRafterData', {}).get('records', []):
            a = r.get('args') or []
            if not a:
                continue
            aid = a[0].get('__acaData__')
            bd = bmap.get(aid, {})
            got = refs.get((a[1] or {}).get('__ref__'))
            rc = refs.get((a[3] or {}).get('__ref__'))  # rafterData
            if not got or not rc or not bd.get('DK'):
                continue
            fc = [x for x in r['ret'] if x.get('type') == 'corner_flyrafter_curve']
            cc = [x for x in r['ret'] if x.get('type') == 'corner_rafter_curve']
            if not fc or not cc:
                continue
            rows.append(dict(
                name=os.path.basename(p)[:-5], bd=bd, pp=got[2],
                rcurve=cc[0]['curve_points'], fcurve=fc[0],
                rafters=rc[2],
            ))
    return rows


def sub(a, b):
    return [a[i] - b[i] for i in range(3)]


def dot(a, b):
    return sum(a[i] * b[i] for i in range(3))


def rot(ry, rz, v):
    x, y, z = v
    x2 = x * math.cos(ry) + z * math.sin(ry)
    z2 = -x * math.sin(ry) + z * math.cos(ry)
    return [x2 * math.cos(rz) - y * math.sin(rz), x2 * math.sin(rz) + y * math.cos(rz), z2]


def main():
    rows = collect()
    print('groups', len(rows))

    print('\n=== A. f0 与翼角线 c0 / 正身飞椽头的关系（DK 倍数）===')
    for g in rows[:10]:
        dk = g['bd']['DK']
        c0 = g['rcurve'][0]
        f0 = g['fcurve']['curve_points'][0]
        flies = [x for x in g['rafters'] if x.get('type') == 'rafter_fly']
        fly0 = flies[0] if flies else None
        if fly0:
            L = fly0['dimensions'][0]
            ry, rz = fly0['rotation'][1], fly0['rotation'][2]
            tip = [fly0['location'][i] + L * math.cos(ry) * math.cos(rz) for i in range(3)]
            tip[1] = fly0['location'][1] + L * math.cos(ry) * math.sin(rz)
            tip[2] = fly0['location'][2] - L * math.sin(ry)
        else:
            tip = [0, 0, 0]
        print(f"  {g['name'][:16]:18s} dk={dk:.3f} f0={[round(v/dk,3) for v in f0]} "
              f"c0={[round(v/dk,3) for v in c0]} tip={[round(v/dk,3) for v in tip]}")

    print('\n=== B. f3 与 c3 的差（DK 倍数）===')
    for g in rows[:10]:
        dk = g['bd']['DK']
        c3 = g['rcurve'][3]
        f3 = g['fcurve']['curve_points'][3]
        print(f"  {g['name'][:16]:18s} dk={dk:.3f} f3-c3={[round((f3[i]-c3[i])/dk,4) for i in range(3)]}")

    print('\n=== C. tilt / offset / head_cut_dir 分布 ===')
    for k in ('tilt', 'offset', 'head_cut_dir'):
        vals = {}
        for g in rows:
            v = g['fcurve'][k]
            key = tuple(round(x, 6) for x in v) if isinstance(v, list) else round(v, 6)
            vals[key] = vals.get(key, 0) + 1
        print(' ', k, len(vals), sorted(vals.items(), key=lambda t: -t[1])[:8])


if __name__ == '__main__':
    main()

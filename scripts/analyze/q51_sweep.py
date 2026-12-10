#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Q51 候选量扫描：n 恒为奇数，找 n 与哪个长度的比值满足「round 后取奇」。"""
import glob
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SAMPLES = os.path.join(ROOT, 'docs', 'data', 'golden2', 'samples')


def load_refs(d):
    refs = {}
    for fn, c in d['calls'].items():
        for r in c['records']:
            refs.setdefault(r.get('ret_ref'), (r['seq'], fn, r['ret']))
    return refs


def bez_len(pts, k=200):
    p0, p1, p2, p3 = pts
    tot = 0.0
    prev = p0
    for i in range(1, k + 1):
        t = i / k
        u = 1 - t
        x = u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0]
        y = u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]
        z = u**3 * p0[2] + 3 * u * u * t * p1[2] + 3 * u * t * t * p2[2] + t**3 * p3[2]
        tot += math.dist(prev, (x, y, z))
        prev = (x, y, z)
    return tot


def collect():
    rows = []
    for p in sorted(glob.glob(os.path.join(SAMPLES, '*.json'))):
        d = json.load(open(p, encoding='utf-8'))
        refs = load_refs(d)
        bmap = {b.get('aca_id'): b.get('bdata', {}) for b in (d.get('buildings') or {}).values()}
        for r in d['calls'].get('dataRafterCorner.getCornerRafterData', {}).get('records', []):
            a = r.get('args') or []
            if not a:
                continue
            aid = a[0].get('__acaData__')
            bd = bmap.get(aid, {})
            pp = refs.get((a[1] or {}).get('__ref__'))
            if not pp:
                continue
            pp = pp[2]
            cr = [x for x in r['ret'] if x.get('type') == 'corner_rafter']
            cv = [x for x in r['ret'] if x.get('type') == 'corner_rafter_curve']
            if not cr or not cv:
                continue
            cv = cv[0]['curve_points']
            n = len(cr)
            e0 = cr[0]['end_point']
            eN = cr[-1]['end_point']
            s0 = cr[0]['start_point']
            sN = cr[-1]['start_point']
            dk = bd.get('DK')
            if not dk:
                continue
            rows.append(dict(
                name=os.path.basename(p)[:-5], n=n, dk=dk,
                fly=bool(bd.get('use_flyrafter')),
                p0=pp[1][0], p1=pp[2][0],
                chord=math.dist(cv[0], cv[3]),
                arc=bez_len(cv),
                eave=math.dist(e0, eN),
                tail=math.dist(s0, sN),
                pitch=pp[1][0] - pp[2][0],
            ))
    return rows


def gap_pyd(W, dk):
    k = math.floor(W / (3 * dk))
    return W / k if k else 3 * dk


def odd(v):
    v = int(v)
    return v + 1 if v % 2 == 0 else v


def main():
    rows = collect()
    print('groups', len(rows))
    print(f"{'sample':20s} {'n':>3s} {'A/gp':>6s} {'ch/gp':>6s} {'arc/g':>6s} "
          f"{'ev/gp':>6s} {'tl/gp':>6s} {'ch/3dk':>7s}")
    for r in rows:
        g = gap_pyd(r['p1'], r['dk'])
        A = r['pitch'] + 21 * r['dk']
        print(f"{r['name'][:20]:20s} {r['n']:3d} {A/g:6.2f} {r['chord']/g:6.2f} "
              f"{r['arc']/g:6.2f} {r['eave']/g:6.2f} {r['tail']/g:6.2f} "
              f"{r['chord']/(3*r['dk']):7.2f}")

    print()
    measures = {
        'A_src/gap': lambda r, g: (r['pitch'] + 21 * r['dk']) / g,
        'chord/gap': lambda r, g: r['chord'] / g,
        'arc/gap': lambda r, g: r['arc'] / g,
        'eave/gap': lambda r, g: r['eave'] / g,
        'tail/gap': lambda r, g: r['tail'] / g,
    }
    for nm, f in measures.items():
        for rnd, lab in ((round, 'round'), (math.floor, 'floor'), (math.ceil, 'ceil')):
            ok = sum(1 for r in rows if odd(rnd(f(r, gap_pyd(r['p1'], r['dk'])))) == r['n'])
            ok2 = sum(1 for r in rows if odd(rnd(f(r, gap_pyd(r['p1'], r['dk']))) + 1) == r['n'])
            print(f'{nm:12s} {lab:6s} hit {ok:2d}/41   (+1 then odd) {ok2:2d}/41')


if __name__ == '__main__':
    main()

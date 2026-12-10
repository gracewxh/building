#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Q51：翼角椽根数 n 的特征普查。

对 41 组翼角，打印所有可能决定 n 的几何量（全部已解析）：
    n, DK, 椽当 sp, 角梁平面长 Lp, 扇形段 A = (c3.x - pEnd.x)/DK,
    上端步长 2DK, 下端 x 等分步长 s, E0/E_{n-1} 坐标, LR 檐椽的尾部 x 边界,
    以及若干比值候选（弧长/椽当 等）。

用法：python scripts/analyze/q51_n.py
"""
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


def collect():
    rows = []
    for p in sorted(glob.glob(os.path.join(SAMPLES, '*.json'))):
        d = json.load(open(p, encoding='utf-8'))
        refs = load_refs(d)
        blds = d.get('buildings') or {}
        recs = d['calls'].get('dataRafterCorner.getCornerRafterData', {}).get('records', [])
        for rec in recs:
            bld = rec['stack'][-1].split('#')[-1]
            ret = rec['ret']
            a = rec['args']
            rd = refs[a[3]['__ref__']][2]
            cr = [x for x in ret if x.get('type') == 'corner_rafter']
            cv = [x for x in ret if x.get('type') == 'corner_rafter_curve']
            if not cr or not cv:
                continue
            cv = cv[0]
            jl = [x for x in rd if x.get('type') == 'jiaoliang']
            yans = [x for x in rd if x.get('type') == 'rafter_yan']
            if not jl or not yans:
                continue
            DK = cv['offset'][0] / 0.75
            # 檐椽间距（取件数最多的那一侧 = 正身）
            yans_sorted = sorted(yans, key=lambda x: -(x.get('array') or {}).get('count', 0))
            y = yans_sorted[0]
            arr = y.get('array') or {}
            sp = math.hypot(*arr['offset'][:2]) if arr else None
            n = len(cr)
            S0 = cr[0]['start_point']
            Sn = cr[-1]['start_point']
            E0 = cr[0]['end_point']
            En = cr[-1]['end_point']
            ps, pe = jl[0]['pStart'], jl[0]['pEnd']
            Lp = math.hypot(ps[0] - pe[0], ps[1] - pe[1])
            c0, c3 = cv['curve_points'][0], cv['curve_points'][3]
            bd = (blds.get(bld) or {}).get('bdata') or (d.get('bdata') or {})
            if isinstance(bd, list):
                bd = bd[0]
            rows.append(dict(
                f=os.path.basename(p)[:-5], bld=bld, n=n, DK=DK, sp=sp, Lp=Lp,
                A=(c3[0] - pe[0]) / DK,
                sE=(En[0] - E0[0]) / (n - 1),
                S0=S0, Sn=Sn, E0=E0, En=En, pe=pe, ps=ps, c0=c0, c3=c3,
                nFB=len(yans_sorted[0].get('array', {}) and [1]),
                yan_count=arr.get('count'), yan_off=arr.get('offset'),
                y1=float(bd.get('y_1') or 0), yr=int(bd.get('y_rooms') or 1),
                rc=float(bd.get('rafter_count') or 1),
                all_yans=[(x.get('side'), (x.get('array') or {}).get('count'),
                           math.hypot(*(x.get('array') or {}).get('offset', [0, 0])[:2]),
                           x.get('location'), x.get('dimensions')) for x in yans],
            ))
    return rows


def main():
    rows = collect()
    print('%-16s %-16s %6s %3s %8s %8s %7s %8s  %7s %7s %7s' % (
        'sample', 'bld', 'DK', 'n', 'A/DK', 'Lp/DK', 'sp/DK', 'sE/DK',
        'E0x/DK', 'Enx/DK', 'Snx/DK'))
    for r in rows:
        print('%-16s %-16s %6.3f %3d %8.3f %8.3f %7.3f %8.4f  %7.3f %7.3f %7.3f' % (
            r['f'][:16], r['bld'][:16], r['DK'], r['n'], r['A'], r['Lp'] / r['DK'],
            (r['sp'] or 0) / r['DK'], r['sE'] / r['DK'],
            r['E0'][0] / r['DK'], r['En'][0] / r['DK'], r['Sn'][0] / r['DK']))
    print()
    print('总组数', len(rows))


if __name__ == '__main__':
    main()

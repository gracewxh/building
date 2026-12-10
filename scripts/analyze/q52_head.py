# -*- coding: utf-8 -*-
"""q52_head.py — 翼角椽（corner_rafter）端点全链条验证

把 pom 源码 `__buildCornerRafter` 的流程在 Python 里重放一遍，与 golden2 的
`dataRafterCorner.getCornerRafterData` 逐根比对 start/end/location/rotation/dimensions。

链条（依据 docs/14 与 docs/13 §6.1 / §6.2）：

  crEnd_k  = pEnd + (0,0,2.75DK) + k·(2DK)·û             û = unit(pStart − pEnd)
  P_k      = Bezier(c0, c0, c2, c3) 上 x = X0 + (c3.x−X0)·k/(n+1) 处   X0 = c0.x − 1.5DK
  crTail   = crEnd_k + (0,0,0.75DK)
  rot0     = align(P_k − crTail)
  crHead   = P_k + R(rot0)·(0.3DK, 0, −0.75DK)            ← 雀台 + 半椽下移
  输出      start = crEnd_k, end = crHead, dim = [|D|, 1.5DK, 1.5DK]

运行：python scripts/analyze/q52_head.py
"""

import glob
import json
import math
import os

SAMPLES = 'docs/data/golden2/samples'
PURLIN_SEAT_DK = 2.75
QUETAI_DK = 0.3
RAFTER_D_DK = 1.5
CURVE_X0_DK = 1.5      # 等分起点 = c0.x − 1.5DK（41 组实测 1.5015±0.002）


def load_refs(d):
    refs = {}
    for fn, c in d['calls'].items():
        for r in c['records']:
            refs.setdefault(r.get('ret_ref'), (r['seq'], fn, r['ret']))
    return refs


def bez(cv, t):
    p0, h0, h1, p1 = cv
    u = 1 - t
    return [u ** 3 * p0[i] + 3 * u * u * t * h0[i] + 3 * u * t * t * h1[i] + t ** 3 * p1[i]
            for i in range(3)]


def bez_x(cv, t):
    return bez(cv, t)[0]


def solve_t(cv, px):
    """二分求 B_x(t) = px，B_x 在 [0,1] 单调递增"""
    lo, hi = 0.0, 1.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if bez_x(cv, mid) < px:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def rot_of(v):
    """alignToVector 约定（dz<0）：[0, atan2(|dz|, hypot(dx,dy)), atan2(dy,dx)]"""
    dx, dy, dz = v
    return [0.0, math.atan2(abs(dz), math.hypot(dx, dy)), math.atan2(dy, dx)]


def basis(rot):
    """R = Rz(rz)·Ry(ry) 的两列：局部 X、局部 Z"""
    ry, rz = rot[1], rot[2]
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    X = (cz * cy, sz * cy, -sy)
    Z = (cz * sy, sz * sy, cy)
    return X, Z


def sub(a, b):
    return [a[i] - b[i] for i in range(3)]


def add(a, b):
    return [a[i] + b[i] for i in range(3)]


def scl(a, s):
    return [a[i] * s for i in range(3)]


def collect():
    rows = []
    for p in sorted(glob.glob(os.path.join(SAMPLES, '*.json'))):
        d = json.load(open(p, encoding='utf-8'))
        refs = load_refs(d)
        bm = {b['aca_id']: b['bdata'] for b in (d.get('buildings') or {}).values()}
        for r in d['calls'].get('dataRafterCorner.getCornerRafterData', {}).get('records', []):
            a = r.get('args') or []
            if not a:
                continue
            bd = bm.get(a[0]['__acaData__'], {})
            dk = bd.get('DK')
            ret = r['ret']
            cr = [x for x in ret if x.get('type') == 'corner_rafter']
            cv = [x for x in ret if x.get('type') == 'corner_rafter_curve']
            if not cr or not cv or not dk:
                continue
            # 角梁 pStart/pEnd（同一次 getRafterData 的返回，靠 args[3] 反查）
            rd = None
            if len(a) >= 4 and isinstance(a[3], dict) and '__ref__' in a[3]:
                got = refs.get(a[3]['__ref__'])
                if got:
                    rd = [x for x in got[2] if x.get('type') == 'jiaoliang']
            if not rd:
                continue
            rows.append(dict(name=os.path.basename(p)[:-5], n=len(cr), dk=dk,
                             cv=cv[0]['curve_points'], cr=cr,
                             pStart=rd[0]['pStart'], pEnd=rd[0]['pEnd']))
    return rows


def predict(g):
    """返回每根椽的 (start, end, rot, dim) 预测"""
    dk = g['dk']
    cv = g['cv']
    n = g['n']
    c0, c3 = cv[0], cv[3]
    pS, pE = g['pStart'], g['pEnd']
    ux = sub(pS, pE)
    ln = math.sqrt(sum(v * v for v in ux))
    uh = scl(ux, 1 / ln)
    X0 = c0[0] - CURVE_X0_DK * dk
    X1 = c3[0]
    out = []
    for k in range(n):
        crEnd = add(add(pE, (0, 0, PURLIN_SEAT_DK * dk)), scl(uh, k * 2 * dk))
        px = X0 + (X1 - X0) * (k + 1) / (n + 1)
        P = bez(cv, solve_t(cv, px))
        crTail = add(crEnd, (0, 0, RAFTER_D_DK / 2 * dk))
        r0 = rot_of(sub(P, crTail))
        XX, ZZ = basis(r0)
        vo = [QUETAI_DK * dk * XX[i] - RAFTER_D_DK / 2 * dk * ZZ[i] for i in range(3)]
        crHead = add(P, vo)
        rot = rot_of(sub(crHead, crEnd))
        ln2 = math.sqrt(sum(v * v for v in sub(crHead, crEnd)))
        dim = [ln2, RAFTER_D_DK * dk, RAFTER_D_DK * dk]
        out.append((crEnd, crHead, rot, dim))
    return out


def main():
    rows = collect()
    print(f'组数 {len(rows)}  件数 {sum(g["n"] for g in rows)}')
    worst = []
    for g in rows:
        pred = predict(g)
        for k, (x, pr) in enumerate(zip(g['cr'], pred), 1):
            S, E, R, D = pr
            for tag, a, b in (('S', x['start_point'], S), ('E', x['end_point'], E)):
                for i, ax in enumerate('xyz'):
                    worst.append((abs(a[i] - b[i]), g['name'], k, tag + ax, a[i], b[i]))
            for i, ax in enumerate('xyz'):
                worst.append((abs(x['rotation'][i] - R[i]), g['name'], k, 'rot' + ax,
                              x['rotation'][i], R[i]))
            for i in range(3):
                worst.append((abs(x['dimensions'][i] - D[i]), g['name'], k, f'dim{i}',
                              x['dimensions'][i], D[i]))
    worst.sort(reverse=True)
    print('最差 12 条：')
    for w in worst[:12]:
        print(f'  {w[0]:.3e}  {w[1][:14]:16s} k={w[2]:2d} {w[3]:6s} gold={w[4]:.6f} pred={w[5]:.6f}')
    # 判据：翼角椽的椽头 x/y 有 2.0e-4 m 的采样量化残差（Q54），故取 5e-4
    tol = 5e-4
    bad = [w for w in worst if w[0] > tol]
    print(f'\n判据 {tol:g}：{len(worst) - len(bad)} / {len(worst)} 字段通过，超差 {len(bad)}')
    print('（椽头 x/y 的 2.0e-4 来自 pyd 的 Bezier 采样量化，非公式误差；'
          '见 rafter.ts::getCornerRafterData 注释）')


if __name__ == '__main__':
    main()

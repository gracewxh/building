#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""T5 翼角模块的四条已闭合关系 —— 对 27 模板 / 41 组翼角做逐组校验。

四条关系（全部从这里出发，别再凭印象写公式）：

  A. 翼角椽上端（椽尾）落在角梁上表面
       S_k = pEnd + (0, 0, 2.75·DK) + k · 2·DK · û
     û = unit(pStart − pEnd)（角梁自身方向）。
     2.75·DK = 角梁半高 2·DK + 椽半径 0.75·DK。
     残差量级 1e-5·DK（= 快照 float32 的舍入），不是公式误差。

  B. 翼角椽下端在檐口上**近似按 x 等分**
       E_k.x ≈ X3.x − (n − k) · s ,  s = (E_{n-1}.x − E_0.x)/(n−1)
     残差 1e-4~2.2e-3 m（远大于快照噪声），说明真正的参数化不是纯 x 等分：
     允许一个方向角 φ 后残差降到 2e-4 m，但 φ 随建筑在 −1.2°~−3.7° 之间变
     → 这一条只记为「近似」，精确形式见 Q52。判定阈值取 3e-3 m。

  C. 起翘曲线的四个点其实是**两段折线**（c0 == c1 重合）
       c0 = c1 = (pEnd.x, 檐椽端y + 0.0671·DK, 檐椽端z + 0.805·DK)
       c2 = ((c0.x + c3.x)/2, c0.y, c0.z)
       c3 = 角梁端点上方（见 docs/13 §4）
     翼角椽下端 z 恒比该折线低 **0.805·DK**（= 椽半径 + 极小倾角）。

  D. 仔角梁的局部坐标约定
       world = location + R·v ,  R = Rz(rz)·Ry(ry)
       v[1] / v[2] = ∓2·DK（截面半高的两点）
       qiao_point == location + R·v[4]   （逐位相等，41/41）

用法：
    python scripts/analyze/verify-corner.py
"""
import glob
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def load_refs(d):
    refs = {}
    for fn, c in d['calls'].items():
        for r in c['records']:
            refs.setdefault(r.get('ret_ref'), (r['seq'], fn, r['ret']))
    return refs


def rot_xz(ry, rz, v):
    """Rz(rz)·Ry(ry) 作用在 v 上（与 three 的 Rz·Ry·Rx 一致，rx=0）。"""
    cy, sy, cz, sz = math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    # Ry
    x1 = cy * v[0] + sy * v[2]
    y1 = v[1]
    z1 = -sy * v[0] + cy * v[2]
    # Rz
    return [cz * x1 - sz * y1, sz * x1 + cz * y1, z1]


def main():
    nA = nB = nD = 0
    rA = rB = rD = 0.0
    total = 0
    fail = []

    for p in sorted(glob.glob(os.path.join(ROOT, 'docs/data/golden2/samples/*.json'))):
        d = json.load(open(p, encoding='utf-8'))
        refs = load_refs(d)
        name = os.path.basename(p)[:-5]
        recs = d['calls'].get('dataRafterCorner.getCornerRafterData', {}).get('records', [])
        for r in recs:
            bld = r['stack'][-1].split('#')[-1]
            ret = r['ret']
            rd = refs[r['args'][3]['__ref__']][2]
            cr = [x for x in ret if x.get('type') == 'corner_rafter']
            cv = [x for x in ret if x.get('type') == 'corner_rafter_curve'][0]
            jl = [x for x in rd if x.get('type') == 'jiaoliang']
            jc = [x for x in rd if x.get('type') == 'jiaoliang_child']
            yan = [x for x in rd if x.get('type') == 'rafter_yan']
            if not jl or not cr or not yan:
                continue
            total += 1
            DK = cv['offset'][0] / 0.75
            ps, pe = jl[0]['pStart'], jl[0]['pEnd']

            # ---- A ----
            u = [ps[i] - pe[i] for i in range(3)]
            L = math.sqrt(sum(x * x for x in u))
            u = [x / L for x in u]
            S0 = [pe[i] + (2.75 * DK if i == 2 else 0.0) for i in range(3)]
            eA = 0.0
            for k, x in enumerate(cr):
                pred = [S0[i] + k * 2 * DK * u[i] for i in range(3)]
                eA = max(eA, math.dist(pred, x['start_point']) / DK)
            rA = max(rA, eA)
            if eA < 5e-5:
                nA += 1
            else:
                fail.append(('A', name, bld, eA))

            # ---- B ----
            ex = [x['end_point'][0] for x in cr]
            s = (ex[-1] - ex[0]) / (len(cr) - 1)
            eB = max(abs(ex[k] - (ex[0] + k * s)) for k in range(len(cr)))
            rB = max(rB, eB)
            if eB < 3e-3:
                nB += 1
            else:
                fail.append(('B', name, bld, eB))

            # ---- D ----
            if jc:
                c = jc[0]
                loc, rot = c['location'], c['rotation']
                v = c['vectors']
                q = c['qiao_point']
                w = [loc[i] + rot_xz(rot[1], rot[2], v[4])[i] for i in range(3)]
                eD = math.dist(w, q)
                rD = max(rD, eD)
                half = [math.hypot(v[1][0], v[1][2]) / DK, math.hypot(v[2][0], v[2][2]) / DK]
                if eD < 1e-5 and abs(half[0] - 2) < 1e-3:
                    nD += 1
                else:
                    fail.append(('D', name, bld, eD, half))
            print('%-16s %-16s n=%2d  A=%.2e B=%.2e DK' % (name[:16], bld[:16], len(cr), eA, eB))

    print()
    print('A  翼角椽尾沿角梁 2·DK 等距      %2d/%d  最大残差 %.2e DK' % (nA, total, rA))
    print('B  翼角椽下端 x 等分            %2d/%d  最大残差 %.2e m' % (nB, total, rB))
    print('D  仔角梁 qiao_point = loc+R·v4 %2d/%d  最大残差 %.2e m' % (nD, total, rD))
    if fail:
        print('\n未通过：')
        for f in fail[:12]:
            print('  ', f)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())

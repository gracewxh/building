# -*- coding: utf-8 -*-
"""q57_cfr.py — 翼角飞椽本体（corner_flyrafter）21 字段全链条反推

以 golden2 为准逐字段验证，源码只提供线索。所有关系必须在 439 件上全量成立。

字段分三类：
  A. 直接来自翼角椽：cr_head / cr_rotation / rotation / location / v5_local
  B. 输入点（需反推）：cfr_head / cfr_head_pre / cr_head_pre
  C. bmesh 逐边位移产物：vectors[0..4] / twist_offset_x/z / head_rotation_matrix
     / head_center / head_extend_offset

运行：python scripts/analyze/q57_cfr.py
"""

import glob
import json
import math
import os

SAMPLES = 'docs/data/golden2/samples'
PURLIN_SEAT_DK = 2.75
YUANCHUAN_D_DK = 1.5
FLYRAFTER_H_DK = 1.5
WANGBAN_H_DK = 0.5
QUETAI_DK = 0.3
FLYRAFTER_EX_DK = 7.0
HEAD_TILE_RATIO = 0.4   # con.FLYRAFTER_HEAD_TILE_RATIO = 1/2.5 → 飞尾平出 = 7/0.4 = 17.5DK
DALIANYAN_Y_DK = 1.5


def load():
    rows = []
    for p in sorted(glob.glob(os.path.join(SAMPLES, '*.json'))):
        d = json.load(open(p, encoding='utf-8'))
        bm = {b['aca_id']: b['bdata'] for b in (d.get('buildings') or {}).values()}
        for r in d['calls'].get('dataRafterCorner.getCornerRafterData', {}).get('records', []):
            a = r.get('args') or []
            ret = r.get('ret')
            if not isinstance(ret, list):
                continue
            cfr = [x for x in ret if isinstance(x, dict) and x.get('type') == 'corner_flyrafter']
            cr = [x for x in ret if isinstance(x, dict) and x.get('type') == 'corner_rafter']
            cfc = [x for x in ret if isinstance(x, dict) and x.get('type') == 'corner_flyrafter_curve']
            if not cfr or not cr or not cfc:
                continue
            bd = None
            if a and isinstance(a[0], dict):
                bd = bm.get(a[0].get('__acaData__'))
            if not bd or not bd.get('DK'):
                bd = d.get('bdata') or {}
            dk = bd.get('DK')
            if not dk:
                continue
            rows.append(dict(name=os.path.basename(p)[:-5], dk=dk, cfr=cfr, cr=cr,
                             cfc=cfc[0], use_pie=bd.get('use_pie')))
    return rows


def sub(a, b):
    return [a[i] - b[i] for i in range(3)]


def add(a, b):
    return [a[i] + b[i] for i in range(3)]


def scl(a, s):
    return [a[i] * s for i in range(3)]


def dot(a, b):
    return sum(a[i] * b[i] for i in range(3))


def norm(a):
    return math.sqrt(dot(a, a))


def rot_of(v):
    dx, dy, dz = v
    return [0.0, math.atan2(abs(dz), math.hypot(dx, dy)), math.atan2(dy, dx)]


def basis(rot):
    """R = Rz(rz)·Ry(ry)·Rx(rx)：返回局部 X/Y/Z 三列"""
    rx, ry, rz = rot
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]
    Rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]]
    Rz = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]
    def mm(A, B):
        return [[sum(A[i][k] * B[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
    R = mm(mm(Rz, Ry), Rx)
    X = [R[i][0] for i in range(3)]
    Y = [R[i][1] for i in range(3)]
    Z = [R[i][2] for i in range(3)]
    return X, Y, Z


def bez(cv, t):
    p0, p1, p2, p3 = cv
    u = 1 - t
    return [u**3 * p0[i] + 3*u*u*t*p1[i] + 3*u*t*t*p2[i] + t**3*p3[i] for i in range(3)]


def line_bezier_intersect(line_start, line_end, cv, tolerance=1e-4):
    """源码 find_intersection + intersect_line_bezier：XY 投影面二分，回代 3D。
    完全复刻源码：t_min=0/t_max=1，每次取 t_mid，若 |bez.y−line_y(bez.x)|<tolerance
    立即返回该 t_mid（故 golden 的 t 是 tolerance 量化的，非精确解）。"""
    ax, ay = line_start[0], line_start[1]
    bx, by = line_end[0], line_end[1]
    def line_y(x):
        if abs(bx - ax) < 1e-15:
            return None
        return ay + (by - ay) * (x - ax) / (bx - ax)
    def diff(t):
        p = bez(cv, t)
        ly = line_y(p[0])
        return None if ly is None else p[1] - ly
    t_min, t_max = 0.0, 1.0
    d_min = diff(t_min)
    for _ in range(10000):
        t_mid = (t_min + t_max) / 2
        d_mid = diff(t_mid)
        if d_mid is None:
            break
        if abs(d_mid) < tolerance:
            return bez(cv, t_mid), t_mid
        if d_min is not None and d_min * d_mid < 0:
            t_max = t_mid
        else:
            t_min = t_mid
            d_min = d_mid
    return None, None


def stat(name, errs, tol):
    errs.sort(reverse=True)
    n_ok = sum(1 for e in errs if e <= tol)
    worst = errs[0] if errs else 0
    print(f'  {name:24s} {n_ok:4d}/{len(errs):4d}  worst={worst:.3e}')


def main():
    rows = load()
    print(f'组数 {len(rows)}  飞椽件数 {sum(len(g["cfr"]) for g in rows)}')
    E = {}  # name -> list of errors
    def rec(k, e):
        E.setdefault(k, []).append(e)

    for g in rows:
        dk = g['dk']
        cr = g['cr']
        cfr = g['cfr']
        cv = g['cfc']['curve_points']
        for k, cf in enumerate(cfr):
            # --- A. 直接关系 ---
            crk = cr[k] if k < len(cr) else cr[-1]
            # cr_head = cr.end_point
            for i, ax in enumerate('xyz'):
                rec('A.cr_head=' + ax, abs(cf['cr_head'][i] - crk['end_point'][i]))
            # cr_rotation = cr.rotation ; rotation = cr.rotation
            for i, ax in enumerate('xyz'):
                rec('A.cr_rot=' + ax, abs(cf['cr_rotation'][i] - crk['rotation'][i]))
                rec('A.rot=' + ax, abs(cf['rotation'][i] - crk['rotation'][i]))
            # location = cr_head + R·(0,0,1.25dk)
            X, Y, Z = basis(crk['rotation'])
            off = scl(Z, (YUANCHUAN_D_DK/2 + WANGBAN_H_DK) * dk)
            pred_loc = add(cf['cr_head'], off)
            for i, ax in enumerate('xyz'):
                rec('A.location=' + ax, abs(cf['location'][i] - pred_loc[i]))
            # v5_local = vectors[4]
            for i, ax in enumerate('xyz'):
                rec('A.v5=' + ax, abs(cf['v5_local'][i] - cf['vectors'][4][i]))
            # vectors[4] = (-17.5dk/cos(ry),0,0)
            ry = crk['rotation'][1]
            pred_v5 = [-FLYRAFTER_EX_DK/HEAD_TILE_RATIO*dk/math.cos(ry), 0, 0]
            for i, ax in enumerate('xyz'):
                rec('A.v5formula=' + ax, abs(cf['vectors'][4][i] - pred_v5[i]))

            # --- B. 输入点 ---
            # cfr_head = 翼角椽椽头→中心直线 ∩ 飞椽定位线（XY 投影求交，回代 3D）
            ip, it = line_bezier_intersect(crk['end_point'], crk['location'], cv)
            if ip is None:
                ip = [float('nan')] * 3
            for i, ax in enumerate('xyz'):
                rec('B.cfr_head=' + ax, abs(cf['cfr_head'][i] - ip[i]))
            # cfr_head_pre = 上一根 / f0
            if k == 0:
                pred_pre = cv[0]
            else:
                pred_pre = cfr[k-1]['cfr_head']
            for i, ax in enumerate('xyz'):
                rec('B.cfr_head_pre=' + ax, abs(cf['cfr_head_pre'][i] - pred_pre[i]))
            # cr_head_pre = 上一根 cr_head
            if k == 0:
                # 第一根来自正身檐椽，先用 golden 值占位，跳过
                pass
            else:
                for i, ax in enumerate('xyz'):
                    rec('B.cr_head_pre=' + ax, abs(cf['cr_head_pre'][i] - cr[k-1]['end_point'][i]))

            # --- C. head_center = vectors[2] ---
            for i, ax in enumerate('xyz'):
                rec('C.head_center=' + ax, abs(cf['head_center'][i] - cf['vectors'][2][i]))

    print('')
    tol = 1e-5
    for k in sorted(E):
        stat(k, E[k], tol)


if __name__ == '__main__':
    main()

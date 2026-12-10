# -*- coding: utf-8 -*-
"""q58_replay.py — 按源码 __drawCornerFlyrafter 流程重放 corner_flyrafter 的 C 类字段

输入（全部来自已闭合的上游）：
  cr_head / cr_rotation / location   （翼角椽，已闭合）
  cfr_head                            （XY 投影交点，已闭合）
  cfr_head_pre / cr_head_pre          （上一根的输入点）
  dk

输出字段验证：vectors[0..4] / twist_offset_x/z / head_rotation_matrix /
              head_extend_offset / head_center

运行：python scripts/analyze/q58_replay.py
"""

import math, sys
sys.path.insert(0, 'scripts/analyze')
from q57_cfr import (load, sub, add, scl, dot, norm, basis, bez,
                     line_bezier_intersect, YUANCHUAN_D_DK, FLYRAFTER_H_DK,
                     WANGBAN_H_DK, QUETAI_DK)


def cross(a, b):
    return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]


def unit(v):
    n = norm(v)
    return [x/n for x in v] if n > 1e-15 else [0,0,0]


def rot_apply(rot, v):
    """R=Rz(rz)Ry(ry)Rx(rx) 作用于向量 v"""
    X, Y, Z = basis(rot)
    return [X[i]*v[0] + Y[i]*v[1] + Z[i]*v[2] for i in range(3)]


def rot_inv_apply(rot, v):
    """R^-1 = R^T 作用于向量 v（局部坐标）"""
    X, Y, Z = basis(rot)
    return [dot(X, v), dot(Y, v), dot(Z, v)]


def align_euler(v):
    """Blender vector.to_track_quat('X','Z').to_euler('XYZ')。
    新 X = unit(v)，新 Z = global Z 在垂直于 X 平面的投影，新 Y = Z×X。
    返回 (rx, ry, rz)。"""
    X = unit(v)
    up = [0, 0, 1]
    Z = sub(up, scl(X, dot(up, X)))
    if norm(Z) < 1e-8:
        up = [0, 1, 0]
        Z = sub(up, scl(X, dot(up, X)))
    Z = unit(Z)
    Y = cross(Z, X)
    # R 列 = X,Y,Z；从 R 提取 XYZ 欧拉角
    R = [[X[0], Y[0], Z[0]], [X[1], Y[1], Z[1]], [X[2], Y[2], Z[2]]]
    ry = math.atan2(-R[2][0], math.hypot(R[0][0], R[1][0]))
    rz = math.atan2(R[1][0], R[0][0])
    rx = math.atan2(-R[1][2], R[2][2])
    return (rx, ry, rz)


def tangent_points(center, radius, point):
    x0, y0 = center
    xp, yp = point
    d = math.hypot(xp-x0, yp-y0)
    if d < radius:
        return []
    theta = math.atan2(yp-y0, xp-x0)
    alpha = math.acos(radius/d)
    return [(x0+radius*math.cos(theta+alpha), y0+radius*math.sin(theta+alpha)),
            (x0+radius*math.cos(theta-alpha), y0+radius*math.sin(theta-alpha))]


def rot_axis_matrix(axis, angle):
    """Rodrigues 4x4 旋转矩阵，绕 axis 转 angle"""
    x, y, z = unit(axis)
    c, s = math.cos(angle), math.sin(angle)
    C = 1 - c
    return [
        [c+x*x*C,     x*y*C-z*s, x*z*C+y*s, 0],
        [y*x*C+z*s,   c+y*y*C,   y*z*C-x*s, 0],
        [z*x*C-y*s,   z*y*C+x*s, c+z*z*C,   0],
        [0, 0, 0, 1],
    ]


def replay(g, k, cfr_head_pre, cr_head_pre, use_golden_head=True):
    dk = g['dk']
    cf = g['cfr'][k]
    cr = g['cr'][k]
    rot = cr['rotation']          # 翼角椽旋转 = cfrObj 旋转
    cr_head = cf['cr_head']
    cfr_head = cf['cfr_head']

    # V1 = (0,0,0)
    v1 = [0.0, 0.0, 0.0]
    # cfrHead_top = R^-1 · (cfr_head - loc)
    loc = cf['location']
    cfr_head_top = rot_inv_apply(rot, sub(cfr_head, loc))   # V2

    # cfrHeadTop2D = (x, z)，切点
    tp = tangent_points((0, 0), YUANCHUAN_D_DK*dk, (cfr_head_top[0], cfr_head_top[2]))
    mid2d = tp[0]                 # 上部交点
    cfr_mid_top = [mid2d[0], 0.0, mid2d[1]]

    # cfr_head_v 与 cfr_head_rotation（矫正为只有 y）
    cfr_head_v = sub(cfr_head_top, cfr_mid_top)
    _, ry_h, _ = align_euler(cfr_head_v)
    cfr_head_rot = (0.0, ry_h, 0.0)

    # V3 = V2 + R(cfr_head_rot)·(0,0,-FLYRAFTER_H*dk)
    v3 = add(cfr_head_top, rot_apply(cfr_head_rot, [0, 0, -FLYRAFTER_H_DK*dk]))
    # V2
    v2 = cfr_head_top
    # V4 = cfrMid_Top + adjv；adj = H*dk*tan(ry/2)，adjv=(-adj,0,0) 旋转 cfr_head_rot
    adj = FLYRAFTER_H_DK*dk*math.tan(ry_h/2)
    adjv = rot_apply(cfr_head_rot, [-adj, 0, 0])
    v4 = add(cfr_mid_top, adjv)
    # V5
    v5 = [-17.5*dk/math.cos(rot[1]), 0.0, 0.0]

    vectors = [v1, v3, v2, v4, v5]

    # ---- twist_offset（椽腰扭向）----
    crLoc = rot_inv_apply(rot, sub(cr_head, loc))
    crpLoc = rot_inv_apply(rot, sub(cr_head_pre, loc))
    cr_shear = sub(crLoc, crpLoc)
    _, cr_ry, cr_rz = align_euler(cr_shear)
    rotz = math.pi/2 + cr_rz
    roty = cr_ry
    offset_x = YUANCHUAN_D_DK*dk*math.tan(rotz)
    l = math.hypot(YUANCHUAN_D_DK*dk, offset_x)
    offset_z = -l*math.tan(roty)

    # ---- head_rotation_matrix ----
    cfrLoc = cfr_head_top
    cfrpLoc = rot_inv_apply(rot, sub(cfr_head_pre, loc))
    vShear = sub(cfrpLoc, cfrLoc)
    Z_axis = unit(cfr_head_v)
    tmp = [1, 0, 0]
    if norm(cross(Z_axis, tmp)) < 1e-6:
        tmp = [0, 1, 0]
    X_axis = unit(cross(tmp, Z_axis))
    Y_axis = cross(Z_axis, X_axis)
    z_proj = scl(Z_axis, dot(vShear, Z_axis))
    x_proj = scl(X_axis, dot(vShear, X_axis))
    xy_proj = sub(vShear, z_proj)
    cosang = dot(xy_proj, x_proj)/(norm(xy_proj)*norm(x_proj))
    cosang = max(-1, min(1, cosang))
    angle = math.acos(cosang)
    hrm = rot_axis_matrix(Z_axis, -angle)

    # ---- head_extend_offset ----
    cfr_shear = sub(cfr_head, cfr_head_pre)
    _, _, cfr_shear_rz = align_euler(cfr_shear)
    shear_z = math.pi/2 - rot[2] + cfr_shear_rz
    extend = FLYRAFTER_H_DK*dk/2*math.tan(shear_z) + QUETAI_DK*dk
    heo = rot_apply(cfr_head_rot, [extend, 0, 0])

    return dict(vectors=vectors, twist_x=offset_x, twist_z=offset_z,
                hrm=hrm, heo=heo, head_center=v2,
                ry_h=ry_h, angle=angle)


def main():
    rows = load()
    E = {}
    def rec(k, e):
        E.setdefault(k, []).append(e)
    for g in rows:
        cfr = g['cfr']
        for k, cf in enumerate(cfr):
            # 上一根输入点：k=0 时取 golden（第一部分先验证 C 类，输入点用 golden）
            if k == 0:
                cfr_pre = cf['cfr_head_pre']
                cr_pre = cf['cr_head_pre']
            else:
                cfr_pre = cfr[k-1]['cfr_head']
                cr_pre = g['cr'][k-1]['end_point']
            r = replay(g, k, cfr_pre, cr_pre)
            # vectors
            for vi in range(5):
                for j, ax in enumerate('xyz'):
                    rec(f'vec[{vi}].{ax}', abs(cf['vectors'][vi][j] - r['vectors'][vi][j]))
            rec('twist_x', abs(cf['twist_offset_x'] - r['twist_x']))
            rec('twist_z', abs(cf['twist_offset_z'] - r['twist_z']))
            # head_rotation_matrix 4x4
            for i in range(4):
                for j in range(4):
                    rec(f'hrm[{i}][{j}]', abs(cf['head_rotation_matrix'][i][j] - r['hrm'][i][j]))
            # head_extend_offset
            for j, ax in enumerate('xyz'):
                rec(f'heo.{ax}', abs(cf['head_extend_offset'][j] - r['heo'][j]))
            # head_center
            for j, ax in enumerate('xyz'):
                rec(f'hc.{ax}', abs(cf['head_center'][j] - r['head_center'][j]))

    print(f'组数 {len(rows)}  件数 {sum(len(g["cfr"]) for g in rows)}')
    for k in sorted(E):
        errs = sorted(E[k], reverse=True)
        nok = sum(1 for e in errs if e <= 1e-5)
        print(f'  {k:16s} {nok:4d}/{len(errs):4d}  worst={errs[0]:.3e}')


if __name__ == '__main__':
    main()

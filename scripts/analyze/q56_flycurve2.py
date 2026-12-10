"""Q56 第二版：验证飞椽定位线的 f0 / f3 解析式。

来源：源码 __buildCornerFlyrafterCurve（机理）+ golden 41 组（数值裁定）
关键差异：源码用 chong*1.5DK（不钳制），pyd 的角梁那条是 clamp(chong-1,0,3)。
用法：python scripts/analyze/q56_flycurve2.py
"""
import math
import sys

sys.path.insert(0, 'scripts/analyze')
from q56_flycurve import collect

DH = 3.0   # DALIANYAN_H = YUANCHUAN_D*2
DY = 1.5   # DALIANYAN_Y = YUANCHUAN_D
SHIFT = 0.75 * math.sqrt(2)  # JIAOLIANG_Y/4*sqrt2


def predict(g):
    dk = g['bd']['DK']
    bd = g['bd']
    pp = g['pp']
    dg = bd.get('dg_extend') or 0 if bd.get('use_dg') else 0
    yan_idx = min(2 if (dg > 1e-9 and bd.get('roof_style') != 8) else 1, len(pp) - 1)
    pin = pp[yan_idx - 1]                       # = x_total/2, y_total/2
    dlys = [x for x in g['rafters'] if x.get('aca_type') == 'rafter_dly_fb']
    if not dlys:
        return None
    dly = dlys[0]
    # dly.rotation = [-flyAng, 0, 0]；offset 先沿局部 Y/Z 再绕 X 转 -flyAng
    phi = -dly['rotation'][0]
    # 源码 2122：大连檐做了 90° 翻转，offset 的 Y/Z 互换且 Y 反号
    ry = DH / 2 * dk * math.cos(phi) + DY / 2 * dk * math.sin(phi)
    rz = -DH / 2 * dk * math.sin(phi) + DY / 2 * dk * math.cos(phi)
    oy, oz = -rz, ry
    pc = [dly['dimensions'][0], dly['location'][1], dly['location'][2]]
    p0 = [pc[0], pc[1] - oy, pc[2] - oz]

    ex = 21 * dk + dg + float(bd.get('chong') or 3) * 1.5 * dk
    qiqiao = float(bd.get('qiqiao') or 0) * 1.5 * dk
    p3 = [pin[0] + ex - SHIFT * dk, pin[1] + ex - oy, pc[2] + qiqiao - oz]
    return [p0, p0, [(p0[0] + p3[0]) / 2, p0[1], p0[2]], p3]


def main():
    rows = collect()
    stat = {}
    worst = {}
    for g in rows:
        pred = predict(g)
        if not pred:
            continue
        gold = g['fcurve']['curve_points']
        for i in range(4):
            for j in range(3):
                k = f'p{i}.{"xyz"[j]}'
                e = abs(pred[i][j] - gold[i][j])
                stat[k] = stat.get(k, 0) + (e <= 1e-5)
                worst[k] = max(worst.get(k, 0), e)
    n = len(rows)
    print(f'{n} 组')
    for k in sorted(stat):
        print(f'  {k:7s} {stat[k]:2d}/{n}  max={worst[k]:.3e}')
    print('\n超差明细（p0/p3）:')
    for g in rows:
        pred = predict(g)
        if not pred:
            continue
        gold = g['fcurve']['curve_points']
        for i in (0, 3):
            e = max(abs(pred[i][j] - gold[i][j]) for j in range(3))
            if e > 1e-5:
                print(f"  {g['name'][:18]:20s} p{i} Δ={e:.3e}  pred={[round(v,5) for v in pred[i]]} gold={[round(v,5) for v in gold[i]]}")


if __name__ == '__main__':
    main()

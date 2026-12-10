# -*- coding: utf-8 -*-
"""
q41_verify.py — 验证「里口木 / 大连檐」的局部坐标解析式（Q41）

上一轮只把 5 档 coef0 的 dly/lkm 常数抄成表，是拟合不是公式。
`q41_fly.py` 的分解显示两者都能写成「沿椽轴 a + 法向 n」两个分量：

  里口木   = 檐椽头 + (−1.05·DK)·a_yan + (+1.65·DK)·n_yan
             1.65 = 椽半径 0.75 + 截面厚 1.8/2   → 下皮坐在檐椽上皮
  大连檐   = 飞椽心 + (flyL − 1.05·DK)·a_fly + (+1.5·DK)·n_fly
             1.5  = 截面厚 3/2                  → 下皮贴飞椽头

其中 a = (0, cosθ, −sinθ)，n = (0, sinθ, cosθ)，θ = rot.y。

本脚本对全部 50 个实例逐件核这两个式子（残差以 DK 为单位）。

用法：python scripts/analyze/q41_verify.py --dir docs/data/golden2
"""

import glob
import json
import math
import os
import argparse

A_ALONG = -1.05
A_PERP = 1.65
D_ALONG = -1.05
D_PERP = 1.5


def axis(rot):
    rx, ry, rz = (list(rot) + [0, 0, 0])[:3]
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    v = (cy, 0.0, -sy)
    x = cz * v[0] - sz * v[1]
    y = sz * v[0] + cz * v[1]
    z = v[2]
    n = math.sqrt(x * x + y * y + z * z) or 1.0
    return (x / n, y / n, z / n)


def endp(it, sign):
    L = float(it["dimensions"][0])
    a = axis(it["rotation"])
    return [it["location"][i] + sign * L / 2.0 * a[i] for i in range(3)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="docs/data/golden2")
    a = ap.parse_args()

    worst = {"lkm": 0.0, "dly": 0.0}
    rows = []
    for f in sorted(glob.glob(os.path.join(a.dir, "samples", "*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        if not d.get("ok"):
            continue
        cr = d["calls"].get("dataRafter.getRafterData")
        if not cr:
            continue
        seen = set()
        for r in cr["records"]:
            inst = r["stack"][0].split("#")[-1]
            if inst in seen:
                continue
            seen.add(inst)
            b = r.get("bdata") or {}
            dk = round(float(b.get("DK") or 0), 6)
            if not dk:
                continue
            its = [it for it in r["ret"] if str(it.get("aca_type", "")).endswith("_fb")]
            by = {}
            for it in its:
                by.setdefault(it["type"], []).append(it)
            if not all(k in by for k in ("rafter_yan", "rafter_fly", "dly", "lkm")):
                continue
            yan, fl, dly, lkm = (by["rafter_yan"][0], by["rafter_fly"][0],
                                 by["dly"][0], by["lkm"][0])
            # 檐椽头坐标系
            th = yan["rotation"][1]
            ay = (0.0, math.cos(th), -math.sin(th))
            ny = (0.0, math.sin(th), math.cos(th))
            tip = endp(yan, 1)
            pred = [tip[i] + A_ALONG * dk * ay[i] + A_PERP * dk * ny[i] for i in range(3)]
            e1 = max(abs(pred[i] - lkm["location"][i]) for i in (1, 2)) / dk
            # 飞椽坐标系
            tf = fl["rotation"][1]
            af = (0.0, math.cos(tf), -math.sin(tf))
            nf = (0.0, math.sin(tf), math.cos(tf))
            Lf = float(fl["dimensions"][0])
            pred2 = [fl["location"][i] + (Lf + D_ALONG * dk) * af[i] + D_PERP * dk * nf[i]
                     for i in range(3)]
            e2 = max(abs(pred2[i] - dly["location"][i]) for i in (1, 2)) / dk
            worst["lkm"] = max(worst["lkm"], e1)
            worst["dly"] = max(worst["dly"], e2)
            rows.append((d["template"], inst, e1, e2))

    for t, i, e1, e2 in rows:
        flag = "" if (e1 < 1e-4 and e2 < 1e-4) else "  <== 残差偏大"
        print("%-20s %-16s lkm %.2e  dly %.2e DK%s" % (t[:20], i[-16:], e1, e2, flag))
    print("\n最坏残差（DK 为单位）：里口木 %.3e  大连檐 %.3e" % (worst["lkm"], worst["dly"]))
    print("换算成米（DK=0.08）：里口木 %.2e m  大连檐 %.2e m"
          % (worst["lkm"] * 0.08, worst["dly"] * 0.08))


if __name__ == "__main__":
    main()

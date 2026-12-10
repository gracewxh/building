# -*- coding: utf-8 -*-
"""
q41_fly.py — 飞椽 / 大连檐 / 里口木 的常数表反查（Q41）

已知：檐椽、花架椽、脑椽三类已 100% 命中（docs/11 §2）。
剩三类件与 `coef[0]`（第 1 架举架系数）一一对应，但常数随 coef0 变：
  · rafter_fly  slope / L / dy / dz
  · dly         dy / dz（斜率与飞椽同）
  · lkm         dy / dz（斜率与檐椽同）
所以本脚本按 coef0 分组，把三类的相对位移（以檐口点 zEave 为原点、单位 DK）
全部列出来，用于判断哪些是常数、哪些要进表。

用法：
  python scripts/analyze/q41_fly.py --dir docs/data/golden2
  python scripts/analyze/q41_fly.py --dir docs/data/golden2 --tpl 硬山
"""

import os
import glob
import json
import math
import argparse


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
    ap.add_argument("--tpl", default="")
    a = ap.parse_args()

    docs = []
    for f in sorted(glob.glob(os.path.join(a.dir, "samples", "*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        if d.get("ok"):
            docs.append(d)

    hdr = ("%-14s %-13s %2s %8s | %7s %7s %7s %7s | %7s %7s | %7s %7s | %8s"
           % ("template", "inst", "rs", "coef0",
              "flySlp", "flyL", "fly_dy", "fly_dz",
              "dly_dy", "dly_dz", "lkm_dy", "lkm_dz", "Lx/DK"))
    print(hdr)
    print("-" * len(hdr))

    for d in docs:
        if a.tpl and a.tpl not in d["template"]:
            continue
        cr = d["calls"].get("dataRafter.getRafterData")
        cp = d["calls"].get("dataPurlin.getPurlinPos")
        if not cr or not cp:
            continue
        pm = {}
        for r in cp["records"]:
            pm[r["stack"][0].split("#")[-1]] = r["ret"]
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
            pts = pm.get(inst) or []
            its = [it for it in r["ret"] if str(it.get("aca_type", "")).endswith("_fb")]
            by = {}
            for it in its:
                by.setdefault(it["type"], []).append(it)
            if not all(k in by for k in ("rafter_yan", "rafter_fly", "dly", "lkm")):
                continue
            yan = by["rafter_yan"][0]
            fl = by["rafter_fly"][0]
            dly = by["dly"][0]
            lkm = by["lkm"][0]
            coef0 = math.tan(yan["rotation"][1])
            yTip = endp(yan, 1)
            # 檐口点 = 檐椽外端；zEave 取该点，yEave 同
            dy_ = lambda it: (it["location"][1] - yTip[1]) / dk
            dz_ = lambda it: (it["location"][2] - yTip[2]) / dk
            print("%-14s %-13s %2s %8.6f | %7.5f %7.3f %+7.4f %+7.4f | %+7.4f %+7.4f "
                  "| %+7.4f %+7.4f | %8.3f" % (
                      d["template"][:14], inst[-13:], b.get("roof_style"), coef0,
                      math.tan(fl["rotation"][1]), fl["dimensions"][0] / dk,
                      dy_(fl), dz_(fl), dy_(dly), dz_(dly), dy_(lkm), dz_(lkm),
                      lkm["dimensions"][0] / dk))
            # 硬山/悬山的 Lx 与第 1 架檩 x 的差
            dge = float(b.get("dg_extend") or 0)
            yi = min(2 if (dge > 1e-9 and b.get("roof_style") != 8) else 1, len(pts) - 1)
            if pts:
                p1 = pts[yi][0]
                print("%-14s %-13s %2s %8s | Lx - pts[%d].x = %+.6f m = %+.4f DK"
                      % ("", "", "", "", yi, lkm["dimensions"][0] - p1,
                         (lkm["dimensions"][0] - p1) / dk))


if __name__ == "__main__":
    main()

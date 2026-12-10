# -*- coding: utf-8 -*-
"""
rafter_pairs.py — 把 getRafterData 的每个件还原成「起止点 + 斜率」，与檩位对照

为什么要还原：
  pyd 返回的是 (location, rotation, dimensions)，而 location 是**几何中心**、
  rotation 是欧拉角、dimensions[0] 是长度。要反推公式必须先转成端点坐标。

  已经验证的旋转约定（三间悬山，yanRafterEnd 精确吻合）：
    圆柱基础轴沿 X → 绕 Y 转 rot[1] → 绕 Z 转 rot[2]（默认 π/2）
    轴向量 a = (0, cos(rot_y), -sin(rot_y))    [rot_z=π/2 时]
    外端 = loc + L/2·a，内端 = loc − L/2·a

输出（CSV）：
  template, instance, type, side, L, rot, slope, x0..z1（起止点）、
  最近檩号、内端相对该檩的 Δy/Δz、外端相对檐口的 Δy/Δz

用法：
  python scripts/analyze/rafter_pairs.py --dir docs/data/golden2 --out docs/data/golden2/rafters.csv
"""

import os
import sys
import json
import glob
import math
import csv
import argparse


def inst_of(rec):
    """调用栈签名里的 building 对象名，例如 七间重檐歇山.上檐"""
    st = rec.get("stack") or []
    if not st:
        return None
    return st[0].split("#")[-1]


def axis_of(rot):
    """圆柱轴单位向量。addCylinderHorizontal 的基轴沿 X。"""
    rx, ry, rz = (list(rot) + [0, 0, 0])[:3]
    # R = Rz(rz) @ Ry(ry) @ Rx(rx)，基轴 (1,0,0)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    cx, sx = math.cos(rx), math.sin(rx)
    # Ry @ (1,0,0) = (cy, 0, -sy)
    v = (cy, 0.0, -sy)
    # Rx 不改变 (1,0,0) 的 x 分量相位，但作用于 y/z：结果仍 (cy, 0, -sy)
    # 再 Rz
    x = cz * v[0] - sz * v[1]
    y = sz * v[0] + cz * v[1]
    z = v[2]
    n = math.sqrt(x * x + y * y + z * z) or 1.0
    return (x / n, y / n, z / n)


def collect(docs):
    """按 (template, instance) 收集 purlin 与 rafter"""
    out = []
    for d in docs:
        calls = d.get("calls") or {}
        cp = calls.get("dataPurlin.getPurlinPos")
        cr = calls.get("dataRafter.getRafterData")
        if not cp or not cr:
            continue
        # purlin：按实例取最后一次（同一实例重复调用结果相同）
        purlins = {}
        for rec in cp["records"]:
            inst = inst_of(rec)
            if inst:
                purlins[inst] = rec["ret"]
        seen = set()
        for rec in cr["records"]:
            inst = inst_of(rec)
            if not inst or inst not in purlins:
                continue
            # 同一实例会被多次重复返回（每次 buildTile 都调一遍），按内容去重
            sig = (inst, json.dumps(rec["ret"], sort_keys=True)[:2000])
            if sig in seen:
                continue
            seen.add(sig)
            b = rec.get("bdata") or (d.get("buildings") or {}).get(inst, {}).get("bdata") or d.get("bdata") or {}
            out.append({
                "template": d["template"],
                "instance": inst,
                "bdata": b,
                "purlin": purlins[inst],
                "items": rec["ret"],
            })
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="docs/data/golden2")
    ap.add_argument("--out", default=None)
    ap.add_argument("--show", default="", help="只看某类型的明细")
    a = ap.parse_args()

    docs = []
    for f in sorted(glob.glob(os.path.join(a.dir, "samples", "*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        if d.get("ok"):
            docs.append(d)

    groups = collect(docs)
    rows = []
    for g in groups:
        pts = g["purlin"]
        b = g["bdata"]
        dk = float(b.get("DK") or 0)
        for it in g["items"]:
            t = str(it.get("type"))
            dim = it.get("dimensions") or []
            loc = it.get("location") or []
            rot = it.get("rotation") or [0, 0, 0]
            if t not in ("rafter_yan", "rafter_fly", "rafter_hua", "rafter_ji",
                         "rafter_curve", "rafter_tympanum", "lkm", "dly"):
                continue
            L = float(dim[0]) if dim else 0.0
            ax = axis_of(rot)
            p0 = [loc[i] - L / 2 * ax[i] for i in range(3)]
            p1 = [loc[i] + L / 2 * ax[i] for i in range(3)]
            # 内端 = 靠近脊的一端（y 小）
            if p0[1] > p1[1]:
                p0, p1 = p1, p0
            slope = math.tan(rot[1]) if abs(rot[1]) < math.pi / 2 else None
            # 最近檩（按 y）
            best, bd = None, 1e9
            for k, p in enumerate(pts):
                dy = abs(p[1] - p0[1])
                if dy < bd:
                    bd, best = dy, k
            # 正心桁 = 有挑檐桁时的 index 1，否则 index 0
            dge = float(b.get("dg_extend") or 0)
            halfY = pts[1][1] if (len(pts) > 1 and dge > 1e-9) else pts[0][1]
            dy = pts[best][1] - p0[1] if best is not None else None
            dz = pts[best][2] - p0[2] if best is not None else None
            rows.append({
                "template": g["template"], "instance": g["instance"], "type": t,
                "side": it.get("side") or "", "DK": round(dk, 6),
                "L": round(L, 6), "L_DK": round(L / dk, 4) if dk else None,
                "rot_y": round(float(rot[1]), 6), "slope": round(slope, 6) if slope else None,
                "x0": round(p0[0], 5), "y0": round(p0[1], 5), "z0": round(p0[2], 5),
                "x1": round(p1[0], 5), "y1": round(p1[1], 5), "z1": round(p1[2], 5),
                "near_k": best, "to_purlin_dy": round(dy, 5) if dy is not None else None,
                "to_purlin_dz": round(dz, 5) if dz is not None else None,
                "n_purlin": len(pts),
                "halfY": round(halfY, 5),
                "dg_ext": round(dge, 5),
            })

    if a.out:
        os.makedirs(os.path.dirname(a.out), exist_ok=True)
        with open(a.out, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
        print("[raf] %d 行 → %s" % (len(rows), a.out))

    if a.show:
        sel = [r for r in rows if r["type"] == a.show]
        print("%-18s %-14s %-7s %-9s %-8s %-9s %-9s %-9s %-6s" % (
            "template", "instance", "L", "L/DK", "slope", "y0", "z0", "dz_purlin", "k"))
        for r in sel[:40]:
            print("%-18s %-14s %-7.4f %-9.3f %-8s %-9.4f %-9.4f %-9s %-6s" % (
                r["template"][:18], r["instance"][-14:], r["L"], r["L_DK"],
                r["slope"], r["y0"], r["z0"], r["to_purlin_dz"], r["near_k"]))


if __name__ == "__main__":
    main()

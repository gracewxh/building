# -*- coding: utf-8 -*-
"""
verify_q31.py — 【已降级为历史脚本，勿用于验收】

  现行复核请用 scripts/analyze/verify_cols.py（起翘点口径，95.1%）。
  本脚本用的 dly 基线在全库只有 9.1% 命中，且黄金库已改为按实例配对
  （本脚本仍按「每个函数取首条」读，会跨实例混用）。

verify_q31.py — 用 docs/08 的公式在全黄金库上复算 tile_cols

公式（docs/08）：
    W  = H + 21·DK + dg_extend + 1.5·DK·chong      （有翼角）
    W  = H                                          （无翼角：悬山/硬山/卷棚）
    cols = round(W / tile_width)
其中 H 取 golden 里 dataRafter.getRafterData 的 dly 长度（按方向分 X / Y）。

本脚本只验证「cols 规则」这一段（T6a），dly 本身由椽链给出，属另一级验证。
"""

import json
import glob
import os
import math
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SAMPLES = os.path.join(ROOT, "docs", "data", "golden", "samples")

WINGED = (1, 2)      # roof_style: 1=庑殿 2=歇山 → 有翼角
NOWING = (3, 4, 6, 7, 8, 9)


def dly_map(sample):
    """从 getRafterData 的返回里取 dly 长度，按方向分组"""
    out = []
    c = sample.get("calls", {}).get("dataRafter.getRafterData")
    if not c:
        return out
    for rec in c.get("records", []):
        ret = rec.get("ret")
        if not isinstance(ret, list):
            continue
        for g in ret:
            if not isinstance(g, dict) or str(g.get("type")) != "dly":
                continue
            dim = g.get("dimensions") or []
            loc = g.get("location") or []
            if len(dim) < 1 or len(loc) < 2:
                continue
            # 沿 X 的连檐：中心 y 远离原点；沿 Y 的连檐：中心 x 远离原点
            axis = "X" if abs(loc[1]) > abs(loc[0]) else "Y"
            out.append((axis, abs(float(dim[0]))))
    # 去重（镜像会重复）
    seen, uniq = set(), []
    for a, v in out:
        k = (a, round(v, 6))
        if k in seen:
            continue
        seen.add(k)
        uniq.append((a, v))
    return uniq


def grids(sample):
    c = sample.get("calls", {}).get("dataTile.getGridData")
    out = []
    if not c:
        return out
    for rec in c.get("records", []):
        ret = rec.get("ret")
        if isinstance(ret, list):
            for g in ret:
                if isinstance(g, dict) and "tile_cols" in g:
                    out.append(g)
    return out


def main():
    files = sorted(glob.glob(os.path.join(SAMPLES, "*.json")))
    rows = []
    for f in files:
        s = json.load(open(f, encoding="utf-8"))
        if not s.get("ok"):
            continue
        b = s.get("bdata") or {}
        tpl = s.get("template")
        DK = float(b.get("DK") or 0)
        dge = float(b.get("dg_extend") or 0.0)
        chong = float(b.get("chong") or 0.0)
        tw = float(b.get("tile_width") or 0.0)
        style = int(b.get("roof_style") or 0)
        dlys = dict(dly_map(s))
        for g in grids(s):
            d = g.get("direction")
            cols = g.get("tile_cols")
            H = dlys.get(d)
            if not H or not tw or not cols:
                continue
            winged = style in WINGED
            W = H + (21 * DK + dge + 1.5 * DK * chong if winged else 0.0)
            pred = int(math.floor(W / tw + 0.5))
            rows.append({
                "tpl": tpl, "dir": d, "style": style, "DK": DK, "tw": tw,
                "H": H, "dge": dge, "chong": chong,
                "W": W, "pred": pred, "obs": cols, "d": pred - cols,
                "winged": winged,
            })

    ok = [r for r in rows if r["d"] == 0]
    print("[q31v] 样本点 %d，命中 %d，命中率 %.1f%%" %
          (len(rows), len(ok), 100.0 * len(ok) / max(1, len(rows))))
    bad = [r for r in rows if r["d"] != 0]
    for r in sorted(bad, key=lambda x: abs(x["d"]), reverse=True):
        print("  ✗ %-16s %s style=%d W=%.4f tw=%.4f pred=%d obs=%d Δ=%+d" % (
            r["tpl"], r["dir"], r["style"], r["W"], r["tw"], r["pred"], r["obs"], r["d"]))
    print()
    for r in rows:
        print("  %s %-16s %s  W=%9.4f  tw=%.4f  pred=%3d obs=%3d %s" % (
            "✓" if r["d"] == 0 else "✗", r["tpl"], r["dir"], r["W"], r["tw"],
            r["pred"], r["obs"], "" if r["d"] == 0 else "Δ%+d" % r["d"]))

    out = os.path.join(ROOT, "docs", "data", "q31", "verify-q31.json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(rows, fh, ensure_ascii=False, indent=1)
    print("\n[q31v] → %s" % out)


if __name__ == "__main__":
    main()

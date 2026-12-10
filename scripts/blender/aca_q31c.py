# -*- coding: utf-8 -*-
"""
aca_q31c.py — Q31 关键实验：用「扫瓦宽找跳变点」反解 tile_cols 内部使用的宽度 W

思路（黑盒反解的标准手法）：
    假设 getGridData 内部是 cols = floor(W / tw)，W 是与 tw 无关的几何宽度。
    那么固定建筑、只改传入的 tileDim['drip_tile_width'] = tw0 * k，
    cols(k) 会在 tw = W/c 处阶梯跳变。
    记录所有跳变点，就能把 W 夹逼到极高精度（不需要知道公式）。

    然后拿 W 去比对候选几何量（大连檐长 / 椽面总宽 / 檐口曲线长 / 加翼角出冲长），
    哪个相等，公式就闭合了。

对照组：三间悬山（无翼角），已知 W 应 = 7.536 = 39 × 0.193231。

用法：
  blender --background --python aca_q31c.py -- --base "三间悬山" --out ...
"""

import bpy
import sys
import os
import json
import math
import importlib
import traceback
import itertools

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
import aca_hook as H   # noqa: E402


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"base": "三间悬山", "kmin": 0.6, "kmax": 1.6, "step": 0.004, "set": {},
         "out": r"D:/桌面/blender古建筑/docs/data/q31"}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--base" and i + 1 < len(argv):
            a["base"] = argv[i + 1]; i += 2
        elif k == "--set" and i + 1 < len(argv):
            kv = argv[i + 1]
            if "=" in kv:
                key, vals = kv.split("=", 1)
                a["set"][key.strip()] = [x.strip() for x in vals.split(",") if x.strip()]
            i += 2
        elif k == "--kmin" and i + 1 < len(argv):
            a["kmin"] = float(argv[i + 1]); i += 2
        elif k == "--kmax" and i + 1 < len(argv):
            a["kmax"] = float(argv[i + 1]); i += 2
        elif k == "--step" and i + 1 < len(argv):
            a["step"] = float(argv[i + 1]); i += 2
        elif k == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        else:
            i += 1
    return a


def mods():
    m = {}
    for n in ("dataPurlin", "dataRafter", "dataRafterCorner", "dataTile",
              "dataRidge", "dataPlatform", "dataDougong", "dataBeam",
              "dataPillar", "dataModel", "dataBuilding"):
        m[n] = importlib.import_module("ACA Builder.acaEngine.%s" % n)
    return m


def tile_dim_data(bd):
    aData = bpy.context.scene.ACA_temp
    tileScale = bd.DK / 0.08 * bd.tile_scale
    bd['tile_width'] = aData.dripTile_source.dimensions.x * tileScale
    bd['tile_length'] = aData.circularTile_source.dimensions.y * tileScale
    bd['tile_width_real'] = bd['tile_width']
    return {
        'tile_length': aData.circularTile_source.dimensions.y * tileScale,
        'tile_height': aData.circularTile_source.dimensions.z * tileScale,
        'tile_scale': tileScale,
        'ridge_top_length': aData.ridgeTop_source.dimensions.x * tileScale,
        'ridge_top_height': aData.ridgeTop_source.dimensions.z * tileScale,
        'ridge_front_length': aData.ridgeFront_source.dimensions.x * tileScale,
        'ridge_front_height': aData.ridgeFront_source.dimensions.z * tileScale,
        'ridge_back_length': aData.ridgeBack_source.dimensions.x * tileScale,
        'ridge_end_length': aData.ridgeEnd_source.dimensions.x * tileScale,
        'ridge_end_height': aData.ridgeEnd_source.dimensions.z * tileScale,
        'chiwen_length': aData.chiwen_source.dimensions.x * tileScale,
        'eave_tile_width': aData.eaveTile_source.dimensions.x * tileScale,
        'eave_tile_length': aData.eaveTile_source.dimensions.y * tileScale,
        'drip_tile_width': aData.dripTile_source.dimensions.x * tileScale,
        'circular_tile_height': aData.circularTile_source.dimensions.z * tileScale,
        'paoshou_lengths': [
            getattr(aData, "paoshou_%d_source" % i).dimensions.x * tileScale
            for i in range(11)
        ],
    }


def main():
    args = get_args()
    os.makedirs(args["out"], exist_ok=True)
    H.patch_redraw()
    b = H.add_building(args["base"])
    if b is None:
        print("[q31c] !! 建建筑失败")
        return
    bd = b.ACA_data
    M = mods()

    geo0 = {"DK": round(float(bd.DK), 6)}
    keys = sorted(args["set"])
    combos = list(itertools.product(*[args["set"][k] for k in keys])) if keys else [()]
    out_rows = []
    for ci, combo in enumerate(combos, 1):
        applied = {}
        for k, v in zip(keys, combo):
            try:
                if k in ("roof_style", "dg_style", "juzhe", "tile_color"):
                    setattr(bd, k, str(int(float(v))))
                else:
                    bd[k] = float(v)
                applied[k] = float(v)
            except Exception as e:
                applied[k] = "ERR:%r" % e
        bd2 = M["dataModel"].pack(bd)
        td0 = tile_dim_data(bd2)
        M["dataPurlin"].clampShoushan(bd2)
        pos = M["dataPurlin"].getPurlinPos(bd2)
        rpos = M["dataRafter"].getRafterPos(bd2, pos)
        # 注意参数顺序：(bData, rafter_pos, purlin_pos)
        # 旧版误写成 (bd2, pos, rpos)，导致 dly 基线差 22DK（Q34）
        rd = M["dataRafter"].getRafterData(bd2, rpos, pos)

        # 与 tw 无关的几何量
        geo = dict(geo0)
        geo["tw0"] = round(float(td0["drip_tile_width"]), 8)
        dly = []
        for r in rd:
            if str(r.get("type")) == "dly":
                dim = r.get("dimensions"); loc = r.get("location")
                dly.append({"len": round(float(dim[0]), 6),
                            "loc": [round(float(x), 4) for x in loc]})
        geo["dly"] = dly
        yan = []
        for r in rd:
            if str(r.get("type")) == "rafter_yan":
                arr = r.get("array") or {}
                off = arr.get("offset") or [0, 0, 0]
                loop = abs(float(off[1])) > abs(float(off[0]))
                yan.append({"axis": "Y-array" if loop else "X-array",
                            "count": arr.get("count"),
                            "offset": round(float(off[1] if loop else off[0]), 8)})
        geo["rafter_yan"] = yan
        try:
            cv = M["dataRafterCorner"].getCornerRafterData(bd2, pos, rpos, rd)
            geo["corner"] = {
                "n": len(cv),
                "kinds": sorted({str(x.get("type")) for x in cv if isinstance(x, dict)}),
                "first": None,
            }
            for x in cv:
                if isinstance(x, dict) and x.get("curve_points"):
                    geo["corner"]["first"] = {
                        "type": str(x.get("type")),
                        "pts": [[round(float(v), 4) for v in pt] for pt in x["curve_points"][:4]],
                    }
                    break
        except Exception as e:
            geo["corner"] = {"err": repr(e)}

        # 扫 k 夹逼 W（cols = round(W/tw)？）
        rows = []
        k = args["kmin"]
        while k <= args["kmax"] + 1e-9:
            td = dict(td0)
            tw = td0["drip_tile_width"] * k
            td["drip_tile_width"] = tw
            try:
                bd["tile_width"] = tw
                bd["tile_width_real"] = tw
                bd3 = M["dataModel"].pack(bd)
                gd = M["dataTile"].getGridData(bd3, rd, rpos, td)
                rows.append({"k": round(k, 5), "tw": round(tw, 8),
                             "cols": {g.get("direction"): g.get("tile_cols") for g in gd}})
            except Exception:
                rows.append({"k": round(k, 5), "tw": round(tw, 8),
                             "err": traceback.format_exc(limit=2)})
            k += args["step"]

        dirs = set()
        for r in rows:
            dirs.update((r.get("cols") or {}).keys())
        bounds = {}
        for d in dirs:
            seq = [(r["tw"], r["cols"][d]) for r in rows
                   if r.get("cols") and r["cols"].get(d)]
            m = {}
            for name in ("floor", "ceil", "round"):
                lo, hi = 0.0, 1e18
                for tw, c in seq:
                    if name == "floor":
                        a, b = c * tw, (c + 1) * tw
                    elif name == "ceil":
                        a, b = (c - 1) * tw, c * tw
                    else:
                        a, b = (c - 0.5) * tw, (c + 0.5) * tw
                    lo = max(lo, a); hi = min(hi, b)
                m[name] = {"ok": hi > lo, "lo": round(lo, 6), "hi": round(hi, 6),
                           "mid": round((lo + hi) / 2, 6) if hi > lo else None,
                           "rel": round((hi - lo) / hi, 6) if hi > lo and hi else None}
            bounds[d] = {"models": m, "n": len(seq),
                         "cols0": seq[len(seq) // 2][1] if seq else None}
        tag = ",".join("%s=%s" % (k, v) for k, v in applied.items()) or "-"
        print("[q31c] %-18s dly=%s yan=%s" % (
            tag, [x["len"] for x in dly], [(y["axis"], y["count"]) for y in yan]))
        for d in sorted(dirs):
            bd_ = bounds[d]
            for name in ("round", "floor", "ceil"):
                v = bd_["models"][name]
                if v["ok"]:
                    print("[q31c]    %s cols=%-3s %-5s W∈[%.6f,%.6f] mid=%.6f rel=%.1e W/tw0=%.4f" % (
                        d, bd_["cols0"], name, v["lo"], v["hi"], v["mid"],
                        v["rel"] or 0, v["mid"] / geo["tw0"]))
        out_rows.append({"i": ci, "set": applied, "geo": geo,
                         "rows": rows, "bounds": bounds})

    p = os.path.join(args["out"], "q31c-%s.json" % args["base"])
    with open(p, "w", encoding="utf-8") as f:
        json.dump({"base": args["base"], "combos": out_rows}, f, ensure_ascii=False, indent=1)
    print("[q31c] → %s" % p)


if __name__ == "__main__":
    main()

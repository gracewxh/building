# -*- coding: utf-8 -*-
"""
aca_q31.py — Q31 专项实验：翼角垄数 Δ 的规则

问题定义（见 docs/07 §3.2）：
    tile_cols = 正身垄数 + 翼角垄数
    正身垄数 = floor(椽面总宽 / tile_width)      ← 悬山样本精确命中
    翼角垄数 Δ = 0（无翼角）… +13（九间庑殿）   ← 规则未知

本脚本做受控实验：
  固定建筑，扫 qiqiao × chong（起翘量、出冲量），
  每次记录 tile_cols、span、tile_width、椽面总宽、翼角椽数，
  并从多个候选公式反算 Δ，看 Δ 随哪个自变量单调走。

用法：
  blender --background --python aca_q31.py -- \
      --base "三间庑殿带月台" --set qiqiao=0,1,2,3,4,5 --set chong=0,1,2,3,4 \
      --out "D:/桌面/blender古建筑/docs/data/q31"
"""

import bpy
import sys
import os
import json
import math
import time
import importlib
import itertools
import traceback

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
import aca_hook as H   # noqa: E402

ENUM_KEYS = ("roof_style", "dg_style", "juzhe", "tile_color")
DIRS = ("X", "Y")


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"base": "三间庑殿带月台", "set": {},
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
        elif k == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        else:
            i += 1
    return a


def mods():
    m = {}
    for n in ("dataPurlin", "dataRafter", "dataRafterCorner", "dataTile",
              "dataRidge", "dataPlatform", "dataDougong", "dataBeam",
              "dataPillar", "dataWall", "dataDoor", "dataFang", "dataBalcony",
              "dataModel", "dataBuilding"):
        m[n] = importlib.import_module("ACA Builder.acaEngine.%s" % n)
    return m


def tile_dim_data(bd):
    """复刻 buildRooftile.py:198 __getTileDimData（明文，直接抄）"""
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


def _plan_dist(p, q):
    return math.hypot(float(q[0]) - float(p[0]), float(q[1]) - float(p[1]))


def curve_meta(g):
    """从网格的三条曲线里取度量：跨距、点数、端点。"""
    out = {}
    for name in ("eave_curve", "side_curve", "tile_curve"):
        c = g.get(name) or {}
        pts = c.get("curve_points") or []
        d = {
            "n": len(pts),
            "start": [round(float(x), 6) for x in pts[0]] if pts else None,
            "end": [round(float(x), 6) for x in pts[-1]] if pts else None,
            "plan": round(_plan_dist(pts[0], pts[-1]), 6) if len(pts) > 1 else 0.0,
            "dist3": round(math.dist([float(x) for x in pts[0]],
                                     [float(x) for x in pts[-1]]), 6) if len(pts) > 1 else 0.0,
        }
        out[name] = d
    return out


def probe_raftw(M, bd, rpos):
    """探 _getRafterTileWidth 的签名与返回值（椽面总宽）"""
    fn = getattr(M["dataRafter"], "_getRafterTileWidth", None)
    if fn is None:
        return {"err": "no such attr"}
    res = {"doc": (fn.__doc__ or "")[:200], "vals": {}}
    for direction in DIRS:
        for idx in range(6):
            for third in (0, 0.0, None):
                try:
                    v = fn(bd, rpos, third, direction, idx)
                    res["vals"]["%s/%d/%r" % (direction, idx, third)] = round(float(v), 6)
                    break
                except Exception:
                    continue
    return res


def pipeline(M, bd):
    bd = M["dataModel"].pack(bd)
    out = {}
    td = tile_dim_data(bd)
    out["tile_width"] = round(float(td["drip_tile_width"]), 6)
    M["dataPurlin"].clampShoushan(bd)
    pos = M["dataPurlin"].getPurlinPos(bd)
    rpos = M["dataRafter"].getRafterPos(bd, pos)
    rd = M["dataRafter"].getRafterData(bd, pos, rpos)
    out["rafter_n"] = len(rd)
    out["rafter_kinds"] = {}
    for r in rd:
        k = str(r.get("type"))
        out["rafter_kinds"][k] = out["rafter_kinds"].get(k, 0) + 1
    out["raftw"] = probe_raftw(M, bd, rpos)

    gd = M["dataTile"].getGridData(bd, rd, rpos, td)
    grids = []
    for g in gd:
        item = {
            "direction": g.get("direction"),
            "tile_cols": g.get("tile_cols"),
            "tile_rows": g.get("tile_rows"),
            "is_corner": g.get("is_corner"),
        }
        item.update(curve_meta(g))
        grids.append(item)
    out["grids"] = grids
    return out


def set_param(bd, key, raw):
    if key in ENUM_KEYS:
        setattr(bd, key, str(raw))
        return
    try:
        v = float(raw)
        if v.is_integer() and key.endswith(("_rooms", "_count")):
            v = int(v)
        bd[key] = v
    except ValueError:
        bd[key] = raw


def delta_report(row):
    """把每个网格的 Δ 算出来：cols − floor(候选跨度 / tw)"""
    tw = row.get("tile_width")
    if not tw:
        return []
    reps = []
    for g in row.get("grids") or []:
        cols = g.get("tile_cols")
        if not cols:
            continue
        sc = g.get("side_curve") or {}
        ec = g.get("eave_curve") or {}
        cand = {
            "side_plan": sc.get("plan", 0),
            "side_dist3": sc.get("dist3", 0),
            "eave_plan": ec.get("plan", 0),
            "eave_dist3": ec.get("dist3", 0),
        }
        d = {}
        for k, v in cand.items():
            d[k] = round(cols - math.floor(v / tw), 3)
        reps.append({"dir": g.get("direction"), "cols": cols,
                     "tw": tw, "spans": {k: round(v, 4) for k, v in cand.items()},
                     "delta": d})
    return reps


def main():
    args = get_args()
    os.makedirs(args["out"], exist_ok=True)
    H.patch_redraw()

    print("[q31] 基准建筑: %s" % args["base"])
    b = H.add_building(args["base"])
    if b is None:
        print("[q31] !! 建建筑失败，模板不是根级模板？")
        return
    bd = b.ACA_data
    M = mods()

    keys = sorted(args["set"])
    grid = [args["set"][k] for k in keys] or [()]
    combos = list(itertools.product(*grid))
    print("[q31] 组合数 %d  %s" % (len(combos), {k: args["set"][k] for k in keys}))
    print("[q31] DK=%.4f  qiqiao=%.2f chong=%.2f tuishan=%.2f rafter_count=%s" % (
        bd.DK, bd.qiqiao, bd.chong, bd.tuishan, bd.rafter_count))

    rows = []
    for n, combo in enumerate(combos, 1):
        t0 = time.time()
        applied = {}
        for k, v in zip(keys, combo):
            try:
                set_param(bd, k, v)
                applied[k] = v
            except Exception as e:
                applied[k] = "ERR:%r" % e
        try:
            r = pipeline(M, bd)
        except Exception:
            r = {"error": traceback.format_exc(limit=3)}
        row = {"i": n, "set": applied, "dur_ms": round((time.time() - t0) * 1000, 1)}
        row.update(r)
        row["delta_reps"] = delta_report(row)
        rows.append(row)

        line = "  ".join("%s cols=%d Δ=%s" % (
            g["dir"], g["cols"], g["delta"]) for g in row["delta_reps"])[:150]
        print("[q31] %2d %-30s %s" % (n, str(applied)[:30], line))

    p = os.path.join(args["out"], "q31-%s.json" % args["base"])
    with open(p, "w", encoding="utf-8") as f:
        json.dump({"base": args["base"],
                   "DK": bd.DK, "rows": rows}, f, ensure_ascii=False, indent=1)
    print("[q31] → %s" % p)


if __name__ == "__main__":
    main()

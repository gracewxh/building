# -*- coding: utf-8 -*-
"""
aca_q31b.py — Q31 第二步：把 getGridData 的真实入参（rafterData）摊开看

已知（docs/07 §3.2）：
    tile_cols = 正身垄数 + 翼角垄数，正身垄数 = floor(椽面总宽 / tile_width)
    但三间庑殿带月台：raftw=6.6, tw=0.3874 → 17，而 cols=27，差 10 垄。

而 aca_q31.py 的扫描显示：
    · qiqiao 对 cols 完全无影响（起翘只改 z，不改瓦垄）
    · chong 每 +2 才让 cols +1，且 X/Y 跳变点不同
    → cols 不是从檐口曲线长度连续算出来的，一定是从「椽数」这种整数量的

本脚本 dump 每组的 array.count / 椽当 / 方向，以及 dataRafterCorner 的翼角椽数，
用来验证「cols = 檐椽数 ± 常数」这类整数关系。
"""

import bpy
import sys
import os
import json
import math
import importlib
import itertools
import traceback

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
import aca_hook as H   # noqa: E402


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"base": "三间庑殿带月台", "set": {}, "out": r"D:/桌面/blender古建筑/docs/data/q31"}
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
              "dataPillar", "dataModel", "dataBuilding"):
        m[n] = importlib.import_module("ACA Builder.acaEngine.%s" % n)
    return m


def tile_dim_data(bd):
    aData = bpy.context.scene.ACA_temp
    tileScale = bd.DK / 0.08 * bd.tile_scale
    bd['tile_width'] = aData.dripTile_source.dimensions.x * tileScale
    bd['tile_length'] = aData.circularTile_source.dimensions.y * tileScale
    bd['tile_width_real'] = bd['tile_width']
    return {'drip_tile_width': aData.dripTile_source.dimensions.x * tileScale,
            'tile_length': aData.circularTile_source.dimensions.y * tileScale,
            'tile_scale': tileScale}


def groups(rd):
    """把 rafterData 压成可比较的摘要"""
    out = []
    for r in rd:
        arr = r.get("array") or {}
        loc = r.get("location")
        rot = r.get("rotation")
        dim = r.get("dimensions")
        off = arr.get("offset")
        out.append({
            "type": str(r.get("type")),
            "count": arr.get("count"),
            "offset": [round(float(x), 6) for x in off] if off else None,
            "loc": [round(float(x), 5) for x in loc] if loc else None,
            "rot_y": round(float(rot[1]), 6) if rot else None,
            "dim": [round(float(x), 5) for x in dim] if dim else None,
        })
    return out


def main():
    args = get_args()
    os.makedirs(args["out"], exist_ok=True)
    H.patch_redraw()
    b = H.add_building(args["base"])
    if b is None:
        print("[q31b] !! 建建筑失败")
        return
    bd = b.ACA_data
    M = mods()

    keys = sorted(args["set"])
    grid = [args["set"][k] for k in keys] or [()]
    combos = list(itertools.product(*grid))
    print("[q31b] %s 组合 %d" % (args["base"], len(combos)))

    rows = []
    for n, combo in enumerate(combos, 1):
        applied = {}
        for k, v in zip(keys, combo):
            try:
                setattr(bd, k, str(v)) if k in ("roof_style", "dg_style", "juzhe") \
                    else bd.__setitem__(k, float(v))
                applied[k] = v
            except Exception as e:
                applied[k] = "ERR:%r" % e
        try:
            bd2 = M["dataModel"].pack(bd)
            td = tile_dim_data(bd2)
            M["dataPurlin"].clampShoushan(bd2)
            pos = M["dataPurlin"].getPurlinPos(bd2)
            rpos = M["dataRafter"].getRafterPos(bd2, pos)
            rd = M["dataRafter"].getRafterData(bd2, pos, rpos)
            row = {"i": n, "set": applied, "tile_width": round(float(td["drip_tile_width"]), 6),
                   "groups": groups(rd)}
            # 翼角椽（若模块有该函数）
            cor = {}
            for fn in ("getCornerRafterPos", "getRafterCornerData", "getCornerRafterData"):
                f = getattr(M["dataRafterCorner"], fn, None)
                if f is None:
                    continue
                for call in (
                    lambda: f(bd2, rpos),
                    lambda: f(bd2, pos, rpos),
                    lambda: f(bd2, pos, rpos, rd),
                ):
                    try:
                        v = call()
                        cor[fn] = {"type": type(v).__name__,
                                   "len": len(v) if hasattr(v, "__len__") else None}
                        if isinstance(v, (list, tuple)) and v and isinstance(v[0], dict):
                            cor[fn]["sample_keys"] = sorted(v[0].keys())
                        break
                    except Exception:
                        continue
            row["corner"] = cor
            # 网格
            try:
                gd = M["dataTile"].getGridData(bd2, rd, rpos, td)
                row["grids"] = [{"dir": g.get("direction"),
                                 "cols": g.get("tile_cols"),
                                 "rows": g.get("tile_rows")} for g in gd]
            except Exception:
                row["grid_error"] = traceback.format_exc(limit=2)
        except Exception:
            row = {"i": n, "set": applied, "error": traceback.format_exc(limit=3)}
        rows.append(row)
        g = row.get("grids") or []
        yan = [(x["type"], x["count"]) for x in row.get("groups", [])
               if x["type"] in ("rafter_yan", "lkm")]
        print("[q31b] %2d %-26s %s  檐椽=%s" % (
            n, str(applied)[:26], [(x["dir"], x["cols"]) for x in g], yan))

    p = os.path.join(args["out"], "q31b-%s.json" % args["base"])
    with open(p, "w", encoding="utf-8") as f:
        json.dump({"base": args["base"], "rows": rows}, f, ensure_ascii=False, indent=1)
    print("[q31b] → %s" % p)


if __name__ == "__main__":
    main()

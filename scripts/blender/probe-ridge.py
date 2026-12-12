# -*- coding: utf-8 -*-
"""
probe-ridge.py — 屋脊（getRidgeData）的依赖探测

屋脊的半长 / 标高 / 曲线点依赖「收山、推山、步架数、举架」，单纯看黄金样本
分不清各项贡献。这里载入真实模板后**只改一个 bData 标量**，重算整条链，
记录 getRidgeData 的完整输出，用差分定位每一项的斜率。

  blender -b --python probe-ridge.py -- D:/tmp/ridge-probe.json 三间悬山,三间庑殿带月台
"""

import bpy
import sys
import os
import json
import importlib


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    return {"out": argv[0] if argv else "D:/tmp/ridge-probe.json",
            "templates": (argv[1].split(",") if len(argv) > 1
                          else ["三间悬山", "三间庑殿带月台", "五间歇山"])}


def U(m):
    return importlib.import_module("ACA Builder.acaEngine.%s" % m)


def aca_type(o):
    try:
        return o.ACA_data.aca_type or ""
    except Exception:
        return ""


def add_building(template):
    before = {o.name for o in bpy.data.objects}
    bpy.ops.aca.add_newbuilding(templateName=template)
    cands = [o for o in bpy.data.objects
             if o.name not in before and aca_type(o) == "building"]
    return cands[0] if cands else None


def num(v):
    try:
        if hasattr(v, "__len__") and not isinstance(v, str):
            return [num(x) for x in v]
        return round(float(v), 9)
    except Exception:
        return v


MUTATIONS = [
    ("base", 0, None),
    ("shoushan", 1, "add"),
    ("shoushan", 2, "add"),
    ("tuishan", -0.4, "add"),
    ("tuishan", 0.4, "add"),
    ("x_2", 0.6, "mul"),
    ("x_2", 1.4, "mul"),
    ("y_2", 0.5, "mul"),
    ("y_2", 1.5, "mul"),
    ("roof_height", 0.8, "mul"),
    ("roof_height", 1.25, "mul"),
    ("pillar_height", 1.2, "mul"),
    ("rafter_count", 1, "add"),
    ("rafter_count", -1, "add"),
    ("qiao", 1, "add"),
    ("shengqi", 0.4, "add"),
    ("qiqiao", 2, "add"),
    ("chong", -1, "add"),
    ("chong", 2, "add"),
]


def main():
    args = get_args()
    _here = os.path.dirname(os.path.abspath(__file__))
    if _here not in sys.path:
        sys.path.insert(0, _here)
    import aca_hook as H
    H.patch_redraw()

    dataModel = U("dataModel")
    purlin = U("dataPurlin")
    rafter = U("dataRafter")
    ridge = U("dataRidge")
    tile = U("dataTile")

    # 瓦件尺寸：与 buildRooftile.__getTileDimData 同源，直接借资产
    def tile_dim(ad):
        aData = bpy.context.scene.ACA_temp
        s = ad["DK"] / 0.08 * ad["tile_scale"]
        return {
            "tile_length": aData.circularTile_source.dimensions.y * s,
            "tile_height": aData.circularTile_source.dimensions.z * s,
            "tile_scale": s,
            "ridge_top_length": aData.ridgeTop_source.dimensions.x * s,
            "ridge_top_height": aData.ridgeTop_source.dimensions.z * s,
            "ridge_front_length": aData.ridgeFront_source.dimensions.x * s,
            "ridge_front_height": aData.ridgeFront_source.dimensions.z * s,
            "ridge_back_length": aData.ridgeBack_source.dimensions.x * s,
            "ridge_end_length": aData.ridgeEnd_source.dimensions.x * s,
            "ridge_end_height": aData.ridgeEnd_source.dimensions.z * s,
            "chiwen_length": aData.chiwen_source.dimensions.x * s,
            "eave_tile_width": aData.eaveTile_source.dimensions.x * s,
            "eave_tile_length": aData.eaveTile_source.dimensions.y * s,
            "drip_tile_width": aData.dripTile_source.dimensions.x * s,
            "circular_tile_height": aData.circularTile_source.dimensions.z * s,
            "paoshou_lengths": [aData["paoshou_%d_source" % i].dimensions.x * s
                                for i in range(11)],
        }

    out = {"templates": [], "cases": []}
    for tpl in args["templates"]:
        b = add_building(tpl)
        if b is None:
            print("[ridge] 无建筑:", tpl)
            continue
        ad = b.ACA_data
        base = {k: ad[k] for k in ad.keys()}
        out["templates"].append(tpl)

        for field, val, mode in MUTATIONS:
            if field != "base":
                try:
                    if mode == "mul":
                        ad[field] = base[field] * val
                    else:
                        ad[field] = type(base[field])(base[field] + val)
                except Exception as e:
                    print("[ridge] 改字段失败", field, repr(e), flush=True)
                    continue
            tag = field if field == "base" else "%s_%s%g" % (field, mode, val)
            print("[ridge]", tpl, tag, flush=True)
            try:
                packed = dataModel.pack(ad)
                ppos = purlin.getPurlinPos(packed)
                rpos = rafter.getRafterPos(packed, ppos)
                rdata = rafter.getRafterData(packed, rpos, ppos, isNormal=True)
                td = tile_dim(ad)
                grets = tile.getGridData(packed, rdata, rpos, td)
                rret = ridge.getRidgeData(packed, rpos, ppos, rdata, td)
            except Exception as e:
                out["cases"].append({"template": tpl, "tag": tag, "err": repr(e)})
                if field != "base":
                    ad[field] = base[field]
                continue
            if field != "base":
                ad[field] = base[field]
            items = [{k: num(v) for k, v in it.items()} for it in (rret or [])]
            grids = []
            for g in (grets or []):
                grids.append({
                    "direction": g.get("direction"),
                    "tile_cols": g.get("tile_cols"),
                    "tile_rows": g.get("tile_rows"),
                    "tile_curve": num(g["tile_curve"]["curve_points"]),
                    "side_curve": num(g["side_curve"]["curve_points"]),
                })
            out["cases"].append({
                "template": tpl, "tag": tag,
                "prof": [[float(p[0]), float(p[1]), float(p[2])] for p in rpos],
                "purlin": [[float(p[0]), float(p[1]), float(p[2])] for p in ppos],
                "tileDim": {k: num(v) for k, v in td.items()},
                "bdata": {k: num(ad[k]) for k in ad.keys()
                          if not hasattr(ad[k], "__len__") or isinstance(ad[k], str)},
                "items": items,
                "grids": grids,
            })
        print("[ridge] 完成模板", tpl)

    os.makedirs(os.path.dirname(args["out"]), exist_ok=True)
    with open(args["out"], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("[ridge] →", args["out"], "cases", len(out["cases"]),
          "err", sum(1 for c in out["cases"] if "err" in c))


if __name__ == "__main__":
    main()

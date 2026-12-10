# -*- coding: utf-8 -*-
"""
aca_q33probe.py — 查清 getRafterData 的 isNormal 参数如何影响 dly（Q33 附带发现）

背景：
  buildTile 调用 getRafterData(..., isNormal=True)，
  而 buildRoof.__buildRafterFrame 调用时不传 isNormal。
  两者返回的 dly（大连檐）长度可能不同（一个含翼角翻转段，一个不含），
  这直接决定 tile_cols 拟合时该用哪个 H。

用法：
  blender --background --python aca_q33probe.py -- --base 三间庑殿带月台
"""

import bpy
import sys
import os
import json
import importlib
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import aca_hook as H  # noqa: E402


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"base": "三间庑殿带月台", "out": r"D:/桌面/blender古建筑/docs/data/q33"}
    i = 0
    while i < len(argv):
        if argv[i] == "--base" and i + 1 < len(argv):
            a["base"] = argv[i + 1]; i += 2
        elif argv[i] == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        else:
            i += 1
    return a


def mod(name):
    return importlib.import_module("ACA Builder.acaEngine.%s" % name)


def dly_list(rd):
    out = []
    for r in rd or []:
        if str(r.get("type")) in ("dly", "lkm", "jiaoliang"):
            dim = r.get("dimensions") or [0]
            loc = r.get("location") or [0, 0, 0]
            out.append({"type": str(r.get("type")),
                        "len": round(float(dim[0]), 6),
                        "loc": [round(float(x), 4) for x in loc]})
    return out


def main():
    a = get_args()
    os.makedirs(a["out"], exist_ok=True)
    H.patch_redraw()

    M = {n: mod(n) for n in ("dataModel", "dataPurlin", "dataRafter",
                            "dataTile", "dataRafterCorner")}
    b = H.add_building(a["base"])
    if b is None:
        print("[q33] 建建筑失败")
        return
    bd = b.ACA_data
    bd2 = M["dataModel"].pack(bd)

    td_data = {}
    aData = bpy.context.scene.ACA_temp
    tileScale = bd.DK / 0.08 * bd.tile_scale
    td = {
        "tile_length": aData.circularTile_source.dimensions.y * tileScale,
        "tile_height": aData.circularTile_source.dimensions.z * tileScale,
        "tile_scale": tileScale,
        "drip_tile_width": aData.dripTile_source.dimensions.x * tileScale,
    }

    M["dataPurlin"].clampShoushan(bd2)
    pos = M["dataPurlin"].getPurlinPos(bd2)
    rpos = M["dataRafter"].getRafterPos(bd2, pos)

    res = {"base": a["base"], "DK": float(bd.DK),
           "tile_scale": float(bd.tile_scale),
           "bd_tile_width": float(bd.get("tile_width", 0)),
           "drip_tile_width": round(float(td["drip_tile_width"]), 8),
           "variants": {}}
    for tag, kw in (("plain", {}), ("isNormal", {"isNormal": True})):
        try:
            rd = M["dataRafter"].getRafterData(bd2, rpos, pos, **kw)
            res["variants"][tag] = {"n": len(rd), "items": dly_list(rd)}
            gd = M["dataTile"].getGridData(bd2, rd, rpos, td)
            res["variants"][tag]["grids"] = [H.ser(g) for g in gd]
        except Exception:
            res["variants"][tag] = {"err": traceback.format_exc(limit=3)}

    for tag, v in res["variants"].items():
        print("[q33] %-9s n=%s" % (tag, v.get("n")))
        for it in v.get("items") or []:
            print("        %-9s len=%-8s loc=%s" % (it["type"], it["len"], it["loc"]))
        for g in v.get("grids") or []:
            print("        grid keys: %s" % list(g)[:30])

    p = os.path.join(a["out"], "q33probe-%s.json" % a["base"])
    with open(p, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    print("[q33] → %s" % p)


if __name__ == "__main__":
    main()

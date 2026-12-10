# -*- coding: utf-8 -*-
"""
aca_q31d.py — 把翼角构件（dataRafterCorner.getCornerRafterData）逐条摊开

目的：确认 tile_cols 内部宽度 W 里的「翼角延伸」到底是哪个几何点算出来的。
      W = 大连檐长 + 檐出 + chong×椽径 + 常数（常数≈6×0.08，疑似按默认斗口写死的米数）
      要从几何上坐实，得看翼角构件的真实坐标。
"""

import bpy
import sys
import os
import json
import importlib
import traceback

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
import aca_hook as H   # noqa: E402


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"base": "三间庑殿带月台", "chong": "3", "out": r"D:/桌面/blender古建筑/docs/data/q31"}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--base" and i + 1 < len(argv):
            a["base"] = argv[i + 1]; i += 2
        elif k == "--chong" and i + 1 < len(argv):
            a["chong"] = argv[i + 1]; i += 2
        elif k == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        else:
            i += 1
    return a


def mods():
    m = {}
    for n in ("dataPurlin", "dataRafter", "dataRafterCorner", "dataTile",
              "dataRidge", "dataModel", "dataBeam"):
        m[n] = importlib.import_module("ACA Builder.acaEngine.%s" % n)
    return m


def main():
    args = get_args()
    os.makedirs(args["out"], exist_ok=True)
    H.patch_redraw()
    b = H.add_building(args["base"])
    if b is None:
        print("[q31d] !! 建建筑失败"); return
    bd = b.ACA_data
    M = mods()
    bd0 = M["dataModel"].pack(bd)
    M["dataPurlin"].clampShoushan(bd0)
    pos = M["dataPurlin"].getPurlinPos(bd0)

    dump = {"base": args["base"], "DK": float(bd.DK), "by_chong": {}}
    for ch in [float(x) for x in args["chong"].split(",")]:
        bd["chong"] = ch
        b2 = M["dataModel"].pack(bd)
        rpos = M["dataRafter"].getRafterPos(b2, pos)
        rd = M["dataRafter"].getRafterData(b2, pos, rpos)
        try:
            cv = M["dataRafterCorner"].getCornerRafterData(b2, pos, rpos, rd)
        except Exception:
            print("[q31d] corner err", traceback.format_exc(limit=2)); cv = []
        items = []
        for x in cv:
            if not isinstance(x, dict):
                continue
            pts = x.get("curve_points") or []
            items.append({
                "type": str(x.get("type")),
                "aca_type": str(x.get("aca_type")),
                "tilt": x.get("tilt"),
                "offset": [round(float(v), 5) for v in (x.get("offset") or [])] or None,
                "diag_loc": [round(float(v), 5) for v in (x.get("diagonal_location") or [])] or None,
                "pts": [[round(float(v), 5) for v in p] for p in pts[:6]],
                "n_pts": len(pts),
            })
        # 角梁/连檐尺寸（判断常数项来源）
        misc = {}
        for r in rd:
            t = str(r.get("type"))
            if t in ("jiaoliang", "jiaoliang_child", "dly", "lkm", "youqiang"):
                dim = r.get("dimensions") or []
                misc.setdefault(t, []).append(
                    {"dim": [round(float(x), 5) for x in dim],
                     "loc": [round(float(x), 5) for x in (r.get("location") or [])]})
        dump["by_chong"][str(ch)] = {"n": len(items), "items": items, "misc": misc,
                                     "DK": float(b2.DK)}
        print("[q31d] chong=%s corner items=%d" % (ch, len(items)))
        for it in items[:2]:
            print("   %-24s pts=%s" % (it["type"], it["pts"]))
        for t, v in misc.items():
            print("   [%s] %s" % (t, v))

    p = os.path.join(args["out"], "q31d-%s.json" % args["base"])
    with open(p, "w", encoding="utf-8") as f:
        json.dump(dump, f, ensure_ascii=False, indent=1)
    print("[q31d] → %s" % p)


if __name__ == "__main__":
    main()

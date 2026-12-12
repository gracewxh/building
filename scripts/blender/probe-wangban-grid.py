# -*- coding: utf-8 -*-
"""
probe-wangban-grid.py — 用**合成檩位**扫描 getWangbanData 的映射函数

pyd 无源码。与其用真实建筑的数据拟合（受廊步/重檐/推山干扰），
不如固定 bData，只喂一个两点的「檩位剖面」，全参数扫一遍：
  Δy（步架水平长）、Δz（举高）、x（通面阔）各取若干档
输出只有一条 fb 望板，location / dimensions / extend_hyp / origin_offset
对 (Δy, Δz) 的依赖就能一次看清。

  blender -b --python probe-wangban-grid.py -- D:/tmp/grid.json
"""

import bpy
import sys
import os
import json
import importlib
from mathutils import Vector


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    return {"out": argv[0] if argv else "D:/tmp/wb-grid.json",
            "template": argv[1] if len(argv) > 1 else "三间悬山"}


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


def main():
    args = get_args()
    _here = os.path.dirname(os.path.abspath(__file__))
    if _here not in sys.path:
        sys.path.insert(0, _here)
    import aca_hook as H
    H.patch_redraw()

    b = add_building(args["template"])
    dataModel = U("dataModel")
    purlin = U("dataPurlin")
    rafter = U("dataRafter")
    wb = U("dataWangban")
    packed = dataModel.pack(b.ACA_data)
    ppos = purlin.getPurlinPos(packed)
    rpos = rafter.getRafterPos(packed, ppos)
    rdata = rafter.getRafterData(packed, rpos, ppos)
    W = float(rpos[0][0])

    out = {"template": args["template"], "W": W, "cases": []}

    def run(dy, dz, x, tag):
        # 两点剖面：檐口点 (x, 4.0, 0) → 上一点 (x, 4.0-dy, dz)
        pl = [Vector((x, 4.0, 0.0)), Vector((x, 4.0 - dy, dz))]
        try:
            ret = wb.getWangbanData(packed, pl, rdata, [])
        except Exception as e:
            out["cases"].append({"tag": tag, "dy": dy, "dz": dz, "x": x,
                                 "err": repr(e)})
            return
        items = []
        for it in ret:
            d = {"type": it.get("type"),
                 "location": num(it.get("location")),
                 "rotation": num(it.get("rotation")),
                 "dimensions": num(it.get("dimensions")),
                 "extend_hyp": num(it.get("extend_hyp")),
                 "origin_offset": num(it.get("origin_offset"))}
            items.append(d)
        out["cases"].append({"tag": tag, "dy": dy, "dz": dz, "x": x,
                             "items": items})

    for dy, dz in [(1.0, 0.0), (1.0, 0.25), (1.0, 0.5), (1.0, 0.75),
                   (2.0, 0.0), (2.0, 0.5), (2.0, 1.0), (2.0, 1.5),
                   (1.5, 0.3), (1.5, 0.9), (0.8, 0.4), (0.8, 0.8)]:
        run(dy, dz, W, "grid")

    # 面阔敏感性（只改 x）
    for x in (W, W * 0.8, W * 1.2):
        run(1.0, 0.5, x, "x-scan")

    os.makedirs(os.path.dirname(args["out"]), exist_ok=True)
    with open(args["out"], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("[grid] →", args["out"], "cases", len(out["cases"]))


if __name__ == "__main__":
    main()

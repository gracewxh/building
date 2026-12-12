# -*- coding: utf-8 -*-
"""
sample-wangban-shan.py — 山面收头四类（bofeng / xiangyanban / shanwall /
wangban_juanpeng）的合成采样

这四类在 23 个模板里只有 34 件（shanwall 2 / xiangyanban 2 / juanpeng 4 /
bofeng 26），常数无法回归。本脚本加载真实模板后**改 bData 标量**
（柱高、台基高、举架、椽数、收山、推山、瓦长……），重新算檩位/椽，
再调 getWangbanData，把四类连同剖面一起存下来。

  blender -b --python sample-wangban-shan.py -- D:/tmp/shan.json 硬山建筑
"""

import bpy
import sys
import os
import json
import copy
import importlib


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    return {"out": argv[0] if argv else "D:/tmp/wb-shan.json",
            "templates": (argv[1].split(",") if len(argv) > 1
                          else ["硬山建筑", "硬山卷棚", "三间悬山",
                                "五间悬山前出廊", "三卷勾连搭"])}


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


WANT = ("bofeng", "xiangyanban", "shanwall", "wangban_juanpeng")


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
    wb = U("dataWangban")

    out = {"templates": [], "cases": []}
    for tpl in args["templates"]:
        b = add_building(tpl)
        if b is None:
            print("[shan] 无建筑:", tpl)
            continue
        ad = b.ACA_data
        base = {k: ad[k] for k in ad.keys()}
        out["templates"].append(tpl)

        # 标量扰动菜单：每项 (字段, 倍率或增量, 标签)
        mutations = [("base", None, None),
                     ("pillar_height", 0.85, "mul"),
                     ("pillar_height", 1.2, "mul"),
                     ("platform_height", 0.5, "mul"),
                     ("platform_height", 1.6, "mul"),
                     ("roof_height", 0.8, "mul"),
                     ("roof_height", 1.25, "mul"),
                     ("rafter_count", 1, "add"),
                     ("rafter_count", -1, "add"),
                     ("shoushan", 1, "add"),
                     ("tuishan", -0.4, "add"),
                     ("tile_length", 1.3, "mul"),
                     ("qiqiao", 2, "add"),
                     ("shengqi", -0.5, "add")]
        for field, val, mode in mutations:
            # pack 需要真实的 IDPropertyGroup（要读 aca_id 等）：只原地改一个字段，
            # 采样后立刻复原 —— 全字段写回会触发 pyd 段错误
            if field != "base":
                if mode == "mul":
                    ad[field] = base[field] * val
                else:
                    ad[field] = type(base[field])(base[field] + val)
            tag = field if field == "base" else "%s_%s%g" % (field, mode, val)
            print("[shan]", tpl, tag, flush=True)
            mut = {k: ad[k] for k in ad.keys()}
            try:
                packed = dataModel.pack(ad)
                ppos = purlin.getPurlinPos(packed)
                rpos = rafter.getRafterPos(packed, ppos)
                rdata = rafter.getRafterData(packed, rpos, ppos)
                ret = wb.getWangbanData(packed, rpos, rdata, [])
            except Exception as e:
                out["cases"].append({"template": tpl, "tag": tag,
                                     "err": repr(e)})
                if field != "base":
                    ad[field] = base[field]
                continue
            if field != "base":
                ad[field] = base[field]
            items = []
            for it in ret:
                if it.get("type") not in WANT:
                    continue
                items.append({k: num(v) for k, v in it.items()})
            prof = [[float(p[0]), float(p[1]), float(p[2])] for p in rpos]
            out["cases"].append({
                "template": tpl, "tag": tag, "prof": prof,
                "bdata": {k: num(v) for k, v in mut.items()
                          if not hasattr(mut[k], "__len__") or isinstance(mut[k], str)},
                "items": json.loads(json.dumps(items, default=str)),
            })
        print('[shan] 完成模板', tpl)
    os.makedirs(os.path.dirname(args["out"]), exist_ok=True)
    with open(args["out"], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("[shan] →", args["out"], "cases", len(out["cases"]),
          "err", sum(1 for c in out["cases"] if "err" in c))


if __name__ == "__main__":
    main()

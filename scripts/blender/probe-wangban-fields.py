# -*- coding: utf-8 -*-
"""
probe-wangban-fields.py — 四类山面收头对 bData **每个字段**的敏感性

前面只改了十几个标量，bofeng/shanwall 的若干点完全不动 —— 说明它们吃的是
别的字段（墙、台基、瓦……）。这里把 bData 所有数值/bool 字段逐一扰动一档，
用「输出点列变化项」反推依赖面，避免逐个猜。

  blender -b --python probe-wangban-fields.py -- D:/tmp/wb-fields.json 硬山建筑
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
    return {"out": argv[0] if argv else "D:/tmp/wb-fields.json",
            "templates": (argv[1].split(",") if len(argv) > 1
                          else ["硬山建筑", "三间悬山", "三卷勾连搭",
                                "七间歇山周围廊"])}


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


def pick(ret):
    out = {}
    for it in ret:
        t = it.get("type")
        if t not in WANT:
            continue
        out.setdefault(t, []).append({k: num(v) for k, v in it.items()})
    return out


def diff(a, b, path=""):
    res = []
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return [path + " len %d→%d" % (len(a), len(b))]
        for i, (x, y) in enumerate(zip(a, b)):
            res += diff(x, y, path + "[%d]" % i)
        return res
    if isinstance(a, dict) and isinstance(b, dict):
        for k in a:
            if k in b:
                res += diff(a[k], b[k], path + "." + k)
        return res
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if abs(a - b) > 1e-9:
            res.append("%s %g→%g Δ=%+.6g" % (path, a, b, b - a))
        return res
    if a != b:
        res.append("%s %r→%r" % (path, a, b))
    return res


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

    out = {"cases": []}
    SKIP = ("template_name", "aca_type", "combo_type", "wall_list",
            "window_list", "step_list", "pillar_net", "geshan_list",
            "asset_list", "detail_list")

    for tpl in args["templates"]:
        b = add_building(tpl)
        if b is None:
            continue
        ad = b.ACA_data
        base = {k: ad[k] for k in ad.keys()}
        packed = dataModel.pack(ad)
        ppos = purlin.getPurlinPos(packed)
        rpos = rafter.getRafterPos(packed, ppos)
        rdata = rafter.getRafterData(packed, rpos, ppos)
        base_out = pick(wb.getWangbanData(packed, rpos, rdata, []))
        rec = {"template": tpl, "types": list(base_out.keys()), "fields": {}}
        print("[fields]", tpl, "types", list(base_out.keys()), flush=True)

        for f, v in base.items():
            if f in SKIP or not isinstance(v, (int, float, bool)):
                continue
            if isinstance(v, bool):
                nv = not v
            elif isinstance(v, int):
                nv = v + 1
            else:
                nv = v * 1.05 + 0.01
            ad[f] = nv
            try:
                packed2 = dataModel.pack(ad)
                p2 = purlin.getPurlinPos(packed2)
                r2 = rafter.getRafterPos(packed2, p2)
                rd2 = rafter.getRafterData(packed2, r2, p2)
                got = pick(wb.getWangbanData(packed2, r2, rd2, []))
                d = diff(base_out, got)
            except Exception as e:
                d = ["EXC %r" % e]
            finally:
                ad[f] = v
            if d:
                rec["fields"][f] = {"to": nv if not isinstance(nv, bool) else nv,
                                   "n": len(d), "diff": d[:14]}
        out["cases"].append(rec)

    os.makedirs(os.path.dirname(args["out"]), exist_ok=True)
    with open(args["out"], "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print("[fields] →", args["out"])


if __name__ == "__main__":
    main()

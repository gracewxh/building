# -*- coding: utf-8 -*-
"""
probe-wangban-shan.py — 山面收头四类的逐项扰动探测

bofeng / xiangyanban / shanwall / wangban_juanpeng 的输出是**点列**，
无法用「件数 + 盒体字段」对账，只能看每个输入怎么影响每个点。
做法：真实模板 → 真实剖面 → 逐点逐轴 +0.1，看输出点列哪些分量变了多少。

  blender -b --python probe-wangban-shan.py -- D:/tmp/shan-probe.json 硬山建筑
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
    return {"out": argv[0] if argv else "D:/tmp/wb-shan-probe.json",
            "template": argv[1] if len(argv) > 1 else "硬山建筑"}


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
    """只留四类，且把点列截断成可比的紧凑结构"""
    out = {}
    for it in ret:
        t = it.get("type")
        if t not in WANT:
            continue
        d = {}
        for k, v in it.items():
            if k in ("type",):
                continue
            d[k] = num(v)
        out.setdefault(t, []).append(d)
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
            res.append("%s %g→%g Δ=%g" % (path, a, b, b - a))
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

    b = add_building(args["template"])
    if b is None:
        print("[probe] 无建筑")
        return
    dataModel = U("dataModel")
    purlin = U("dataPurlin")
    rafter = U("dataRafter")
    wb = U("dataWangban")
    packed = dataModel.pack(b.ACA_data)
    ppos = purlin.getPurlinPos(packed)
    rpos = rafter.getRafterPos(packed, ppos)
    rdata = rafter.getRafterData(packed, rpos, ppos)

    base_p = [[float(p[0]), float(p[1]), float(p[2])] for p in rpos]
    base = pick(wb.getWangbanData(packed, rpos, rdata, []))
    out = {"template": args["template"], "prof": base_p, "base": base, "exp": {}}
    print("[probe] prof", base_p)
    print("[probe] base", json.dumps(base, ensure_ascii=False)[:400])

    def exp(name, mut_p=None):
        p = copy.deepcopy(base_p)
        if mut_p:
            p = mut_p(p)
        try:
            got = pick(wb.getWangbanData(
                packed, [__import__("mathutils").Vector(q) for q in p], rdata, []))
            out["exp"][name] = diff(base, got)
        except Exception as e:
            out["exp"][name] = "EXC %r" % e

    n = len(base_p)
    for i in range(n):
        for ax, an in ((0, "x"), (1, "y"), (2, "z")):
            def f(p, i=i, ax=ax):
                p[i][ax] += 0.1
                return p
            exp("p%d_%s+0.1" % (i, an), f)
    # 反向：檐口点整条抬高 / 压低
    exp("all_z+0.1", lambda p: [[q[0], q[1], q[2] + 0.1] for q in p])
    exp("all_x+0.1", lambda p: [[q[0] + 0.1, q[1], q[2]] for q in p])
    # 去掉脊点
    exp("drop_last", lambda p: p[:-1])

    os.makedirs(os.path.dirname(args["out"]), exist_ok=True)
    with open(args["out"], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("[probe] →", args["out"])


if __name__ == "__main__":
    main()

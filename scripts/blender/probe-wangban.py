# -*- coding: utf-8 -*-
"""
probe-wangban.py — 黑盒探测 dataWangban.getWangbanData 的映射关系

思路：pyd 无源码。用真实建筑拿到 bData / purlin / rafter 三份真实入参，
再**逐项扰动**其中一个，看输出怎么变 —— 每个字段对哪个输入、什么系数敏感，
一次实验就能定死，比拟合 162 条记录快且不会过拟合。

用法：
  blender -b --python probe-wangban.py -- "D:/out.json"
"""

import bpy
import sys
import os
import json
import copy
import importlib
from mathutils import Vector


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    return {"out": argv[0] if argv else "D:/tmp/wangban-probe.json",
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
    """Vector / float / 嵌套 → 纯 python 数值"""
    try:
        if hasattr(v, "__len__") and not isinstance(v, str):
            return [num(x) for x in v]
        return round(float(v), 9)
    except Exception:
        return v


def call_wb(wb, bData, purlin, rafter):
    pl = [Vector(q) if not isinstance(q, Vector) else q for q in purlin]
    ret = wb.getWangbanData(bData, pl, rafter, [])
    out = []
    for x in ret:
        d = {}
        for k, v in x.items():
            if isinstance(v, (int, float, str, bool)) or v is None:
                d[k] = v
            elif k in ("type",):
                d[k] = v
            else:
                d[k] = num(v)
        # 只保留标量/向量字段，避免巨量顶点干扰
        for drop in ("verts", "ridgeCurveVerts", "curve_points"):
            if drop in d and len(str(d[drop])) > 2000:
                d[drop] = "len=%d" % len(x[drop])
        out.append(d)
    return out


def diff(a, b, path=""):
    """逐字段比较，返回变化项"""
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
            res.append("%s %g→%g  Δ=%g" % (path, a, b, b - a))
        return res
    if a != b:
        res.append("%s %r→%r" % (path, a, b))
    return res


def main():
    args = get_args()
    # background 模式下 viewport 重绘会 poll 失败，必须置空（同 aca_hook.patch_redraw）
    _here = os.path.dirname(os.path.abspath(__file__))
    if _here not in sys.path:
        sys.path.insert(0, _here)
    import aca_hook as H
    H.patch_redraw()
    b = add_building(args["template"])
    print("[probe] building:", b.name if b else None)
    bData = b.ACA_data

    dataModel = U("dataModel")
    purlin = U("dataPurlin")
    rafter = U("dataRafter")
    wb = U("dataWangban")

    packed = dataModel.pack(bData)
    ppos = purlin.getPurlinPos(packed)                  # 含挑檐桁
    rpos = rafter.getRafterPos(packed, ppos)            # 剔除挑檐桁
    rdata = rafter.getRafterData(packed, rpos, ppos)
    base_p = [num(p) for p in rpos]                     # 望板的第 2 入参 = rafter_pos
    base_r = rdata
    print("[probe] purlin", base_p)

    base = call_wb(wb, packed, base_p, base_r)
    print("[probe] 望板条目 %d" % len(base))
    out = {"template": args["template"], "base": base, "exp": {}}

    def exp(name, mut_p=None, mut_r=None, mut_b=None):
        p = copy.deepcopy(base_p)
        r = copy.deepcopy(base_r)
        if mut_p:
            p = mut_p(p)
        if mut_r:
            r = mut_r(r)
        bd = packed
        if mut_b:
            mut_b(bd)
        try:
            got = call_wb(wb, bd, p, r)
            out["exp"][name] = diff(base, got)
        except Exception as e:
            out["exp"][name] = "EXC %r" % e

    exp("purlin_z_+0.1", mut_p=lambda p: [[q[0], q[1], q[2] + 0.1] for q in p])
    exp("purlin_y_+0.1", mut_p=lambda p: [[q[0], q[1] + 0.1, q[2]] for q in p])
    exp("purlin_x_+0.1", mut_p=lambda p: [[q[0] + 0.1, q[1], q[2]] for q in p])
    exp("purlin_drop_last_ridge", mut_p=lambda p: p[:-1])
    def only(i, axis, dv):
        def f(p):
            q = copy.deepcopy(p)
            q[i][axis] += dv
            return q
        return f
    exp("p0_y_+0.1", mut_p=only(0, 1, 0.1))
    exp("p1_y_+0.1", mut_p=only(1, 1, 0.1))
    exp("p1_z_+0.1", mut_p=only(1, 2, 0.1))
    exp("p2_y_+0.1", mut_p=only(2, 1, 0.1))
    exp("flat_all_z0", mut_p=lambda p: [[q[0], q[1], 0.0] for q in p])
    exp("rafter_shift_y_+0.1",
        mut_r=lambda r: [dict(x, location=[x["location"][0], x["location"][1] + 0.1, x["location"][2]])
                         if "location" in x else x for x in r])
    exp("rafter_empty", mut_r=lambda r: [])

    os.makedirs(os.path.dirname(args["out"]), exist_ok=True)
    with open(args["out"], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("[probe] →", args["out"])


if __name__ == "__main__":
    main()

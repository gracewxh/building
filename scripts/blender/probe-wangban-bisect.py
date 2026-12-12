# -*- coding: utf-8 -*-
"""
probe-wangban-bisect.py — 扫 `getWangbanData` 里 bisect（45° 山面剪裁）的出现条件

背景：33 件 `wangban_fb` 带 bisect、59 件不带，判据既不是「x 递减」也不是
「切面确实切到板」—— 庑殿的檐口架切、歇山的檐口架不切，只能黑盒扫。

做法：拿真实模板的剖面 (y, z) 不动，只改 x 序列（控制「哪几架收山」），
逐个 case 看 fb 各架的 bisect 有无 + pStart/pEnd/pCut 数值。

用法：
  blender -b --python probe-wangban-bisect.py -- D:/tmp/wb-bisect.json [模板]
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
    return {"out": argv[0] if argv else "D:/tmp/wb-bisect.json",
            "template": argv[1] if len(argv) > 1 else "三间庑殿带月台"}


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


def norm_num(v):
    if isinstance(v, dict):
        return {k: norm_num(x) for k, x in v.items()}
    try:
        if hasattr(v, "__len__") and not isinstance(v, str):
            return [norm_num(x) for x in v]
        return round(float(v), 6)
    except Exception:
        return v


def call_wb(wb, bData, purlin, rafter):
    pl = [Vector(q) if not isinstance(q, Vector) else q for q in purlin]
    ret = wb.getWangbanData(bData, pl, rafter, [])
    out = []
    for x in ret:
        d = {"type": x.get("type")}
        for k, v in x.items():
            if k == "type":
                continue
            if isinstance(v, (int, float, bool)) or v is None:
                d[k] = v
            elif k in ("location", "rotation", "dimensions", "extend_hyp",
                       "origin_offset", "mirror_axis", "mirror_merge", "bisect"):
                d[k] = norm_num(v)
        out.append(d)
    return out


def main():
    args = get_args()
    _here = os.path.dirname(os.path.abspath(__file__))
    if _here not in sys.path:
        sys.path.insert(0, _here)
    import aca_hook as H
    H.patch_redraw()
    b = add_building(args["template"])
    print("[bisect] building:", b.name if b else None)
    bData = b.ACA_data

    dataModel = U("dataModel")
    purlin = U("dataPurlin")
    rafter = U("dataRafter")
    wb = U("dataWangban")

    packed = dataModel.pack(bData)
    ppos = purlin.getPurlinPos(packed)
    rpos = rafter.getRafterPos(packed, ppos)
    rdata = rafter.getRafterData(packed, rpos, ppos)
    base_p = [norm_num(p) for p in rpos]
    print("[bisect] base profile", base_p)
    out = {"template": args["template"], "dk": float(bData.DK),
           "base_profile": base_p, "cases": []}

    n = len(base_p) - 1
    x0 = base_p[0][0]
    step = x0 / max(n, 1)

    def run(name, xs, rafter_data=None):
        p = [[xs[i], base_p[i][1], base_p[i][2]] for i in range(len(base_p))]
        try:
            got = call_wb(wb, packed, p, rafter_data if rafter_data is not None else rdata)
        except Exception as e:
            out["cases"].append({"name": name, "xs": xs, "err": repr(e)})
            return
        fbs = [g for g in got if g["type"] == "wangban_fb"]
        from collections import Counter
        cnt = dict(Counter(g["type"] for g in got))
        rec = []
        out["cases"].append({"name": name, "xs": xs, "n": n, "cnt": cnt, "fb": rec})
        for i, it in enumerate(fbs[:n]):
            bs = it.get("bisect")
            rec.append({
                "i": i,
                "dxx": round(xs[i + 1] - xs[i], 4),
                "len": it["dimensions"][0] if it.get("dimensions") else None,
                "bisect": bool(bs),
            })
            if bs:
                rec[-1]["pS"] = bs["pStart"]
                rec[-1]["pC"] = bs["pCut"]
                rec[-1]["pE"] = bs["pEnd"]
                rec[-1]["cOut"] = bs.get("clear_outer")
                rec[-1]["cIn"] = bs.get("clear_inner")
        rec.append({"cnt": cnt})

    # --- x 序列扫描（其余 y/z 用真实值） ---
    run("all_equal", [x0] * (n + 1))
    for k in range(1, n + 1):
        # 前 k 架收山（x 递减），其余保持
        xs = list([x0 - step * min(i, k) for i in range(n + 1)])
        run("dec_first_%d" % k, xs)
    for k in range(1, n + 1):
        # 后 k 架收山
        xs = [x0] * (n + 1)
        for i in range(n - k + 1, n + 1):
            xs[i] = x0 - step * (i - (n - k))
        run("dec_last_%d" % k, xs)
    # 只有中间一架收山
    if n >= 3:
        xs = [x0] * (n + 1)
        xs[1] = x0 - step
        xs[2] = x0 - step
        run("dec_mid_only", xs)
    # 收山后又回退（山花线）
    xs = [x0] * (n + 1)
    for i in range(min(2, n + 1)):
        xs[i] = x0 - step * i
    if n >= 2:
        xs[2] = x0 - step * 1.6
        for i in range(3, n + 1):
            xs[i] = x0 - step * 1.2
    run("dec_then_back", xs)

    os.makedirs(os.path.dirname(args["out"]) or ".", exist_ok=True)
    with open(args["out"], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("[bisect] →", args["out"])


if __name__ == "__main__":
    main()

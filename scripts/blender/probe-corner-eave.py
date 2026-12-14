# -*- coding: utf-8 -*-
"""
probe-corner-eave.py — 抓「小连檐」扫掠结果的真顶点（插件会把它合进「翼角椽架」）

为什么要它：
  小连檐（`buildRoof.__buildCornerRafterEave`）不是资产，是 bevel 截面沿翼角曲线扫掠的
  生成几何，建完楼就被 `joinObjects` 合进「翼角椽架」，事后找不到。这里在合并前拦一刀，
  把它的世界顶点、材质、以及扫掠曲线（含源码末尾追加的延长点）一起导出。

  拿到真值才能定三件读源码定不下来的事：
    1. bevel 截面（局部 X=宽 / Y=高，origin 偏到「下皮外沿」）在曲线标架里到底朝哪；
    2. `tilt = −檐椽 rotation.y` 怎么参与；
    3. 端点延长 bpoints[2] = pEnd + (100DK, 0, 6DK) 的实际走向。

用法：
  blender -b --python scripts/blender/probe-corner-eave.py -- \
      "三间庑殿带月台" "D:/tmp/corner-eave-probe.json"
"""
import bpy
import json
import math
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

import importlib  # noqa: E402

import aca_hook as H  # noqa: E402

# 插件是「ACA Builder」包，只能按完整包名导入；buildRoof 用 `from . import utils`，
# 所以改 utils.joinObjects 能直接生效
PKG = "ACA Builder"
utils = importlib.import_module(PKG + ".utils")
buildRoof = importlib.import_module(PKG + ".buildRoof")

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
template = argv[0] if argv else "三间庑殿带月台"
out_json = argv[1] if len(argv) > 1 else "D:/tmp/corner-eave-probe.json"

out = {"template": template, "objects": [], "curves": []}

_orig_join = utils.joinObjects


def patched_join(objList, *a, **k):
    try:
        print("[join]", k.get("newName"), len(objList), [o.name for o in objList][:6])
    except Exception:
        pass
    hits = [o for o in objList if "小连檐" in o.name and o.type == "MESH"]
    for o in hits:
        me = o.data
        mw = o.matrix_world
        verts = [tuple(round(v, 6) for v in (mw @ vv.co)) for vv in me.vertices]
        out["objects"].append({
            "name": o.name,
            "verts": len(verts),
            "faces": len(me.polygons),
            "materials": [ms.material.name if ms.material else None for ms in o.material_slots],
            "matrix_world": [round(x, 6) for row in mw for x in row],
            "v": verts,
        })
        # 只留第一件（四角是镜像出来的，形状重复）
        break
    return _orig_join(objList, *a, **k)


utils.joinObjects = patched_join

# 曲线也要抢在删除前：翼角参考线在 `__buildCornerRafterCurve` 里建、最后被 delObject
_orig_del = utils.delObject


def patched_del(o, *a, **k):
    try:
        if o is not None and "翼角椽" in o.name and getattr(o, "type", "") == "CURVE":
            cd = o.data
            sp = cd.splines[0]
            out["curves"].append({
                "name": o.name,
                "resolution_u": cd.resolution_u,
                "bevel_mode": cd.bevel_mode,
                "bevel_object": cd.bevel_object.name if cd.bevel_object else None,
                "bevel_depth": round(cd.bevel_depth, 6),
                "matrix_world": [round(x, 6) for row in o.matrix_world for x in row],
                "points": [
                    {
                        "co": [round(x, 6) for x in bp.co],
                        "hl": [round(x, 6) for x in bp.handle_left],
                        "hr": [round(x, 6) for x in bp.handle_right],
                        "tilt": round(bp.tilt, 6),
                    }
                    for bp in sp.bezier_points
                ],
            })
    except Exception:
        pass
    return _orig_del(o, *a, **k)


utils.delObject = patched_del

_orig_eave = buildRoof.__buildCornerRafterEave


def dump_mesh(o):
    me = o.data
    mw = o.matrix_world
    out["objects"].append({
        "name": o.name,
        "verts": len(me.vertices),
        "faces": len(me.polygons),
        "materials": [ms.material.name if ms.material else None for ms in o.material_slots],
        "matrix_world": [round(x, 6) for row in mw for x in row],
        "v": [tuple(round(x, 6) for x in (mw @ vv.co)) for vv in me.vertices],
        "poly": [list(pp.vertices) for pp in me.polygons][:80],
    })


def _plain(vv):
    try:
        return [round(float(x), 6) for x in vv]
    except Exception:
        try:
            return round(float(vv), 6)
        except Exception:
            return str(vv)


def wrapped_eave(buildingObj, crCurveData, *a, **k):
    try:
        out["crCurveData"] = {kk: _plain(vv) for kk, vv in dict(crCurveData).items()}
    except Exception:
        out["crCurveData"] = {"_err": "unsupported"}
    r = _orig_eave(buildingObj, crCurveData, *a, **k)
    bpy.context.view_layer.update()
    print("[eave] 返回", r.name, r.type, len(r.data.vertices) if r.type == "MESH" else "-")
    print("[eave] data", json.dumps(out["crCurveData"], ensure_ascii=False)[:600])
    if r.type == "MESH":
        dump_mesh(r)
    return r


buildRoof.__buildCornerRafterEave = wrapped_eave

H.patch_redraw()
b = H.add_building(template)
if b is None:
    raise SystemExit("建楼失败")
bpy.context.view_layer.update()

with open(out_json, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False)
print("[probe] 写出 %s  小连檐 %d 件 / 曲线 %d 条" % (out_json, len(out["objects"]), len(out["curves"])))
for o in out["objects"]:
    print("   mesh", o["name"], o["verts"], "顶点", o["faces"], "面", o["materials"])
for c in out["curves"]:
    print("   curve", c["name"], len(c["points"]), "点  bevel=", c["bevel_object"],
          "mats?", c["resolution_u"])

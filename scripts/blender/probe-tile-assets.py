# -*- coding: utf-8 -*-
"""
probe-tile-assets.py — 瓦作资产（瓦件 / 脊件）的原点、bbox、顶点数、材质

为什么要单独探它：
  渲染层要把瓦件按网格面逐块摆上去，需要三个只有 .blend 里才有的量：
    ① 原点在世界坐标的哪里（`__setTile` 的矩阵位移直接落在原点上，
       瓦件靠 `offset_z = -tileHeight` 对齐网格面，原点位置决定瓦顶贴不贴面）；
    ② 真实 bbox（资产可能是 y 向上、或带旋转，不能只看 dimensions）；
    ③ 顶点数（决定能不能用 InstancedMesh 一坨画完）。

用法：
  blender -b --factory-startup --python scripts/blender/probe-tile-assets.py -- \
      "D:/Acablinder/acaAssets.blend"
"""
import bpy
import json
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
blend = argv[0]
bpy.ops.wm.open_mainfile(filepath=blend)

NAMES = [
    "Flat-Tile", "Circular-Tile", "Eave-Tile", "Drip-Tile",
    "Ridge-Top", "Ridge-Back", "Ridge-Front", "Ridge-End",
    "Chiwen", "CornerChiwen", "PagodaTop", "VerticalRidgeBeast", "CornerDrainBeast",
]

out = []
for name in NAMES:
    ob = bpy.data.objects.get(name)
    if ob is None:
        out.append({"name": name, "missing": True})
        continue
    mw = ob.matrix_world
    corners = [mw @ Vector(c) for c in ob.bound_box]
    lo = [min(c[i] for c in corners) for i in range(3)]
    hi = [max(c[i] for c in corners) for i in range(3)]
    mats = [m.name for m in ob.data.materials] if ob.type == "MESH" else []
    # 直接顶点 bbox（bound_box 是局部盒，换算后是 AABB，够用）
    rec = {
        "name": name,
        "type": ob.type,
        "verts": len(ob.data.vertices) if ob.type == "MESH" else 0,
        "polys": len(ob.data.polygons) if ob.type == "MESH" else 0,
        "origin": [round(c, 6) for c in ob.matrix_world.translation],
        "loc": [round(c, 6) for c in ob.location],
        "rot": [round(c, 6) for c in ob.rotation_euler],
        "scale": [round(c, 6) for c in ob.scale],
        "dimensions": [round(c, 6) for c in ob.dimensions],
        "bbox_lo": [round(c, 6) for c in lo],
        "bbox_hi": [round(c, 6) for c in hi],
        "materials": mats,
        "parent": ob.parent.name if ob.parent else None,
        "modifiers": [m.name for m in ob.modifiers],
    }
    out.append(rec)

print("=" * 70)
for r in out:
    print(json.dumps(r, ensure_ascii=False))
print("=" * 70)
print(json.dumps(out, ensure_ascii=False))

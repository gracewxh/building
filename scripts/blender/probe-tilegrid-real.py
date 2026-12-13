# -*- coding: utf-8 -*-
"""
probe-tilegrid-real.py — 用真实 golden 曲线喂 BuildTileGrid，导出 web 端要对齐的网格顶点

为什么要它：
  BuildTileGrid 的输入端是三个 Curve 对象（不是控制点数组），
  所以 web 端要复刻瓦面网格，必须先知道「控制点 → 曲线」这一步怎么求值
  （檐口是贝塞尔 CCB、正身/侧边是 NURBS order_u=4）。
  这里直接把某条 golden 记录的曲线重建出来跑一遍，导出顶点，
  web 端就能拿同一组输入验证自己的近似算法差多少。

用法：
  blender -b --factory-startup --python scripts/blender/probe-tilegrid-real.py -- \
      "D:/Acablinder/acaAssets.blend" "D:/tmp/golden-tile-full/samples/七间歇山周围廊.json" \
      "D:/tmp/tg-real.json" [record] [direction]
"""
import bpy
import json
import math
import sys

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
blend = argv[0]
golden = argv[1]
out_json = argv[2]
rec_i = int(argv[3]) if len(argv) > 3 else 0
direction = argv[4] if len(argv) > 4 else "X"

bpy.ops.wm.open_mainfile(filepath=blend)

data = json.load(open(golden, encoding="utf-8"))
rec = data["calls"]["dataTile.getGridData"]["records"][rec_i]
grid = next(g for g in rec["ret"] if g["direction"] == direction)
cols = grid["tile_cols"] * 2
rows = grid["tile_rows"]


def nubs_curve(name, pts, order_u=4, tilt=0.0):
    """对齐 utils.addCurveByPoints：NURBS + use_endpoint_u"""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.resolution_u = 24
    sp = cu.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (p[0], p[1], p[2], 1.0)
        sp.points[i].tilt = tilt
    sp.use_endpoint_u = True
    sp.order_u = order_u
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def bezier_curve(name, bez, tilts=None):
    """对齐 utils.addBezierByPoints（CCB 模式：多组 [co, hl, hr] + tilt）"""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.resolution_u = 24
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(bez) - 1)
    for i, (co, hl, hr) in enumerate(bez):
        bp = sp.bezier_points[i]
        bp.co = co
        bp.handle_left = hl
        bp.handle_right = hr
        bp.handle_left_type = "FREE"
        bp.handle_right_type = "FREE"
        bp.tilt = tilts[i] if tilts else 0.0
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    return ob


ec = grid["eave_curve"]
tc = grid["tile_curve"]
sc = grid["side_curve"]

if ec["type"] and "yingshan" in ec["type"]:
    eave = nubs_curve("P_eave", ec["curve_points"], order_u=2)
else:
    eave = bezier_curve("P_eave", ec["bezier_points"], ec.get("tilts"))
tile = nubs_curve("P_tile", tc["curve_points"], order_u=4, tilt=math.radians(90))
side = nubs_curve("P_side", sc["curve_points"], order_u=4)

# __drawTileGrid：三条曲线 origin 统一设到「正心瓦口点」，否则 Instance on Points
# 会把曲线的世界坐标再叠加一次点位（实测 y 直接翻倍）
if ec["type"] and "yingshan" in ec["type"]:
    curve_origin = ec["curve_points"][0]
else:
    curve_origin = ec["bezier_points"][0][0]
for ob in (eave, tile, side):
    ob.data.transform(__import__("mathutils").Matrix.Translation(
        [-c for c in curve_origin]))
    ob.location = curve_origin

obj = bpy.data.objects["TileGrid"]
g = obj.copy()
g.data = obj.data.copy()
bpy.context.scene.collection.objects.link(g)
mod = g.modifiers["GeometryNodes"]
for sock, val in (("Socket_0", tile), ("Socket_2", eave), ("Socket_3", side),
                  ("Input_7", cols), ("Input_8", rows)):
    mod[sock] = val
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
me = g.evaluated_get(dg).to_mesh()
verts = [[round(c, 6) for c in v.co] for v in me.vertices]

print("=" * 70)
print("cols(verts)", cols, "rows(verts)", rows, "got", len(verts))
print("eave type", ec["type"], "npts", len(ec["curve_points"]))
print("tile npts", len(tc["curve_points"]), "side npts", len(sc["curve_points"]))
json.dump({"cols": cols, "rows": rows, "verts": verts,
           "eave": ec, "tile": tc, "side": sc},
          open(out_json, "w", encoding="utf-8"), ensure_ascii=False)
print("written", out_json)
print("=" * 70)

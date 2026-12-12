# -*- coding: utf-8 -*-
"""
probe-tilegrid-output.py — 用受控输入喂 BuildTileGrid，导出输出顶点，反推映射规律

为什么要它：
  BuildTileGrid 有 24 个节点、32 条连线，纯读连接表容易推错
  （Sample Index + Capture Attribute 的索引语义、Realize 后的点序都要实测）。
  这里用三条**已知的直线**（檐口 / 正身坡线 / 侧边坡线）跑一遍，导出顶点，
  就能直接看出：输出是几行几列、行列如何由三条曲线决定、有没有波形起伏。

用法：
  blender -b --factory-startup --python scripts/blender/probe-tilegrid-output.py -- \
      "D:/Acablinder/acaAssets.blend" out.json [cols] [rows]
"""

import bpy
import json
import sys


def make_curve(name, pts, order_u=4, tilt=0.0):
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


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    blend = argv[0]
    out_json = argv[1] if len(argv) > 1 else "tilegrid-out.json"
    cols = int(argv[2]) if len(argv) > 2 else 6
    # 第 4 个参数：翼角线抬升量（0 = 与正身相同，用于分辨是否插值）
    lift = float(argv[4]) if len(argv) > 4 else 0.0
    rows = int(argv[3]) if len(argv) > 3 else 6

    bpy.ops.wm.open_mainfile(filepath=blend)

    # 受控输入：
    #   檐口：沿 X，y=0，z=0，从 x=0 到 x=10（GridCols 列）
    #   正身坡线：y 从 0 到 6，z 从 0 到 3（GridRows 行）
    #   侧边坡线：与正身完全相同（先做平面，排除起翘干扰）
    eave = make_curve("T_eave", [(0, 0, 0), (2.5, 0, 0), (5, 0, 0), (7.5, 0, 0), (10, 0, 0)])
    tile = make_curve("T_tile", [(0, 0, 0), (0, 1.5, 0.75), (0, 3, 1.5), (0, 4.5, 2.25), (0, 6, 3)])
    side = make_curve("T_side", [(10, 0, 0), (10, 1.5, 0.75 + lift * 0.25), (10, 3, 1.5 + lift * 0.5), (10, 4.5, 2.25 + lift * 0.75), (10, 6, 3 + lift)])

    obj = bpy.data.objects["TileGrid"]
    # 复制一份，避免污染资产
    grid = obj.copy()
    grid.data = obj.data.copy()
    bpy.context.scene.collection.objects.link(grid)

    mod = grid.modifiers["GeometryNodes"]
    for sock, val in (("Socket_0", tile), ("Socket_2", eave), ("Socket_3", side),
                      ("Input_7", cols), ("Input_8", rows)):
        mod[sock] = val

    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    ev = grid.evaluated_get(dg)
    me = ev.to_mesh()
    verts = [[round(c, 5) for c in v.co] for v in me.vertices]
    polys = [list(p.vertices) for p in me.polygons]
    uvs = None
    if me.uv_layers.active:
        uvs = [[round(c, 5) for c in d.uv] for d in me.uv_layers.active.data]

    print("=" * 70)
    print("cols", cols, "rows", rows, "sideLift", lift)
    print("verts", len(verts), "polys", len(polys))
    print("vert count / rows =", len(verts) / rows, " => per-row columns?")
    for i in range(min(len(verts), rows + 2)):
        print(f"  v{i:3d}", verts[i])
    print("  ...")
    for i in range(max(0, len(verts) - 3), len(verts)):
        print(f"  v{i:3d}", verts[i])
    if polys:
        print("first polys", polys[:4])
        print("last polys", polys[-2:])
    xs = sorted({round(v[0], 4) for v in verts})
    ys = sorted({round(v[1], 4) for v in verts})
    zs = sorted({round(v[2], 5) for v in verts})
    print("unique x", xs)
    print("unique y", ys)
    print("unique z", zs)

    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(
            {"cols": cols, "rows": rows, "verts": verts, "polys": polys, "uvs": uvs},
            f,
            ensure_ascii=False,
        )
    ev.to_mesh_clear()
    print("written", out_json)
    print("=" * 70)


main()

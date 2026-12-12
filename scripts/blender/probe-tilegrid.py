# -*- coding: utf-8 -*-
"""
probe-tilegrid.py — 导出瓦面生成器 TileGrid 的几何节点结构

为什么要它：
  buildRooftile.__drawTileGrid 不自己算瓦面顶点，而是把三条曲线
  （檐口线 / 正身坡线 / 侧边瓦垄线）+ GridCols/GridRows 塞进资产 TileGrid 的
  GeometryNodes。瓦面的波形（板瓦凹、筒瓦凸）全在节点组里，源码看不到。
  不摸清节点图，就没法在 web 端复刻同一片瓦面。

用法：
  blender -b --factory-startup --python scripts/blender/probe-tilegrid.py -- \
      "D:/Acablinder/acaAssets.blend"
"""

import bpy
import json
import sys


def sock_desc(sockets):
    out = []
    for s in sockets:
        d = {"name": s.name, "type": s.type, "identifier": s.identifier}
        try:
            d["default"] = s.default_value if not hasattr(s.default_value, "__len__") else list(s.default_value)
        except Exception:
            pass
        out.append(d)
    return out


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if not argv:
        raise SystemExit("需要参数：源 .blend")
    blend = argv[0]
    bpy.ops.wm.open_mainfile(filepath=blend)

    obj = bpy.data.objects.get("TileGrid")
    if obj is None:
        cands = [o.name for o in bpy.data.objects if "Tile" in o.name or "tile" in o.name]
        raise SystemExit("找不到 TileGrid；候选：" + ", ".join(cands))

    print("=" * 70)
    print("OBJECT", obj.name, "type", obj.type)
    print("  dims", [round(v, 5) for v in obj.dimensions])
    print("  loc", [round(v, 5) for v in obj.location])
    if obj.type == "MESH":
        print("  verts", len(obj.data.vertices), "polys", len(obj.data.polygons))
        print("  uv_layers", [u.name for u in obj.data.uv_layers])
        print("  materials", [m.name if m else None for m in obj.data.materials])

    for m in obj.modifiers:
        print("  MODIFIER", m.type, m.name, "show_viewport", m.show_viewport)
        if m.type != "NODES":
            continue
        ng = m.node_group
        print("  NODE GROUP", ng.name, "nodes", len(ng.nodes), "links", len(ng.links))
        print("  -- interface --")
        for it in ng.interface.items_tree:
            row = {
                "item": it.item_type,
                "name": getattr(it, "name", None),
                "in_out": getattr(it, "in_out", None),
                "socket_type": getattr(it, "socket_type", None),
                "identifier": getattr(it, "identifier", None),
            }
            dv = getattr(it, "default_value", None)
            if dv is not None:
                try:
                    row["default"] = list(dv) if hasattr(dv, "__len__") else dv
                except Exception:
                    pass
            print("   ", json.dumps(row, ensure_ascii=False))
        print("  -- inputs (modifier-level) --")
        for key in m.keys():
            if key.startswith("Socket"):
                print("   ", key, "=", m[key])
        print("  -- nodes --")
        for n in ng.nodes:
            print(f"   [{n.bl_idname}] name={n.name!r} label={n.label!r} mute={n.mute}")
            ins = sock_desc(n.inputs)
            outs = sock_desc(n.outputs)
            if ins:
                print("      in :", json.dumps(ins, ensure_ascii=False)[:600])
            if outs:
                print("      out:", json.dumps(outs, ensure_ascii=False)[:600])
            # 关键节点的属性（如 Grid / Resample / Curve to Mesh）
            for attr in ("grid_x", "grid_y", "size_x", "size_y", "data_type", "mode",
                         "use_spline", "spline_type", "length", "count", "resolution"):
                if hasattr(n, attr):
                    v = getattr(n, attr)
                    if not hasattr(v, "__len__"):
                        print(f"      {attr} = {v}")
        print("  -- links --")
        for l in ng.links:
            print(f"   {l.from_node.name}.{l.from_socket.name} -> {l.to_node.name}.{l.to_socket.name}")

    print("=" * 70)


main()

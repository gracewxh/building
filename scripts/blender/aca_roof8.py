# -*- coding: utf-8 -*-
"""
aca_roof8.py — 单体「歇山卷棚（roof_style=8）」基准抓取 + 参考渲染

用户反馈：单体建筑选第 8 档屋顶（UI 标称「卷棚勾连搭」）时错误很多。
golden2 里只有「三卷勾连搭」这一组（7 开间）覆盖 roof_style=8，
单体默认参数（三间悬山 3×3）没有基准，所以单独抓一份：

  1) 建「三间悬山」→ 把 roof_style 改成 '8' → 重建
  2) 截获 acaEngine 的 get*Data 返回值 → JSON（可直接喂 ts 的 diff 脚本）
  3) 渲染正/侧/俯三张参考图

用法：
  blender -b --factory-startup --python scripts/blender/aca_roof8.py -- \
      --out docs/data/roof8 --img docs/render-blender-roof8
"""
import bpy
import sys
import os
import json
import traceback
from mathutils import Vector

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

import aca_hook as H          # noqa: E402
import aca_golden as G        # noqa: E402


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"out": "docs/data/roof8", "img": "docs/render-blender-roof8",
         "template": "三间悬山", "roof": "8", "dg": None}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        elif k == "--img" and i + 1 < len(argv):
            a["img"] = argv[i + 1]; i += 2
        elif k == "--template" and i + 1 < len(argv):
            a["template"] = argv[i + 1]; i += 2
        elif k == "--roof" and i + 1 < len(argv):
            a["roof"] = argv[i + 1]; i += 2
        elif k == "--dg" and i + 1 < len(argv):
            a["dg"] = argv[i + 1]; i += 2
        else:
            i += 1
    return a


def setup_render():
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [
        e.bl_rna.identifier for e in [] ] else 'BLENDER_EEVEE'
    try:
        sc.render.engine = 'BLENDER_EEVEE_NEXT'
    except Exception:
        sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = 1400
    sc.render.resolution_y = 1000
    sc.render.film_transparent = False
    # 世界
    w = sc.world or bpy.data.worlds.new("World")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.55, 0.6, 0.66, 1)
        bg.inputs[1].default_value = 1.2
    # 太阳
    if not any(o.type == 'LIGHT' for o in bpy.data.objects):
        ld = bpy.data.lights.new('sun', 'SUN')
        ld.energy = 3.5
        lo = bpy.data.objects.new('sun', ld)
        sc.collection.objects.link(lo)
        lo.rotation_euler = (0.9, 0.2, 0.7)


def shoot(name, cam_dir, ortho_scale, target):
    sc = bpy.context.scene
    cam = bpy.data.objects.get('rcam')
    if cam is None:
        cd = bpy.data.cameras.new('rcam')
        cam = bpy.data.objects.new('rcam', cd)
        sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = ortho_scale
    d = Vector(cam_dir).normalized()
    cam.location = Vector(target) + d * 60
    direction = (Vector(target) - cam.location).normalized()
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    sc.render.filepath = os.path.abspath(name) + '.png'
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as e:
        print('[roof8] render error', repr(e))
    print('[roof8] ->', sc.render.filepath, 'exists', os.path.exists(sc.render.filepath))


def main():
    args = get_args()
    bpy.ops.wm.open_mainfile(filepath='D:/桌面/ACA建筑古韵/acaAssets.blend')
    try:
        bpy.ops.object.mode_set(mode='OBJECT')
    except Exception:
        pass

    H.MAXDEPTH = 14
    H.patch_redraw()

    G.delete_buildings()
    b = H.add_building(args["template"])
    if b is None:
        raise SystemExit('建建筑失败')

    bd = b.ACA_data
    bd.roof_style = args["roof"]
    bd.rafter_count = 6
    bd.use_flyrafter = True
    # 斗栱档位：Blender 不会在 Python 赋值时触发 update 回调，
    # 所以连同 dg_height / dg_extend 一起按 dougong.ts 的表 × dg_scale 写入
    if args["dg"] is not None:
        DG = {'0': (0.416, 0.0), '1': (0.576, 0.24), '2': (0.736, 0.48),
              '3': (0.736, 0.48), '4': (0.896, 0.72), '5': (0.99, 0.45)}
        h, ex = DG[args["dg"]]
        sc = bd.dg_scale
        bd.dg_style = args["dg"]
        bd.dg_height = h * sc[2]
        bd.dg_extend = ex * sc[0]
        print('[roof8] dg', args["dg"], 'height', round(bd.dg_height, 4), 'extend', round(bd.dg_extend, 4))
    print('[roof8] roofs_style now =', bd.roof_style, '| rafter', bd.rafter_count)
    bpy.context.view_layer.update()

    rec = H.Recorder(maxrec=0, track_ids=True)
    H.install(rec, None)
    rec.log = {}

    try:
        bpy.ops.aca.update_building(buildingName=b.name)
    except Exception:
        traceback.print_exc()

    nfn = len(rec.log)
    ncall = sum(v["count"] for v in rec.log.values())
    print("[roof8] 函数 %d 调用 %d" % (nfn, ncall))

    out = {
        "template": "%s_roof%s" % (args["template"], args["roof"]),
        "ok": True,
        "bdata": G.bdata_snapshot(b),
        "buildings": G.buildings_snapshot(),
        "calls": rec.log,
    }
    os.makedirs(os.path.join(args["out"], "samples"), exist_ok=True)
    tag = "%s_roof%s%s" % (args["template"], args["roof"], "" if args["dg"] is None else "_dg" + args["dg"])
    p = os.path.join(args["out"], "samples", tag + ".json")
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("[roof8] golden ->", p)

    # 渲染参考
    setup_render()
    # 取建筑整体包围盒（只算本建筑层级）
    pts = []
    stack = [b]
    seen = set()
    while stack:
        o = stack.pop()
        if o.name in seen:
            continue
        seen.add(o.name)
        if o.type == 'MESH':
            for c in o.bound_box:
                pts.append(o.matrix_world @ Vector(c))
        stack.extend(list(o.children))
    print('[roof8] bbox objects', len(seen))
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c = (mn + mx) / 2
    size = mx - mn
    print('[roof8] bbox', [round(v, 2) for v in mn], [round(v, 2) for v in mx])
    s = max(size.x, size.y, size.z) * 1.35
    shoot(args["img"] + '-front', (0, -1, 0.22), s, c)
    shoot(args["img"] + '-side', (-1, -0.15, 0.25), s, c)
    shoot(args["img"] + '-top', (0.05, -0.12, 1.0), s, c)


if __name__ == '__main__':
    main()

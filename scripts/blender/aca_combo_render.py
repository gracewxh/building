# -*- coding: utf-8 -*-
"""
aca_combo_render.py — 组合模板参考渲染

用途：把 Blender 插件里某个组合模板（如「一殿一卷垂花门」）原样建出来，
渲染正/侧/斜三张参考图，用于和 Web 端渲染逐处对照。

用法：
  blender -b --python scripts/blender/aca_combo_render.py -- \
      --template "一殿一卷垂花门" --img docs/render-blender-chuihua

注意：不要加 --factory-startup（那样 ACA Builder 插件不会加载）。
"""
import bpy
import sys
import os
from mathutils import Vector

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

import aca_hook as H          # noqa: E402
import aca_golden as G        # noqa: E402


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"template": "一殿一卷垂花门", "img": "docs/render-blender-combo",
         "views": "iso,front,side,back", "res": 1400}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--template" and i + 1 < len(argv):
            a["template"] = argv[i + 1]; i += 2
        elif k == "--img" and i + 1 < len(argv):
            a["img"] = argv[i + 1]; i += 2
        elif k == "--views" and i + 1 < len(argv):
            a["views"] = argv[i + 1]; i += 2
        elif k == "--res" and i + 1 < len(argv):
            a["res"] = int(argv[i + 1]); i += 2
        elif k == "--norender":
            a["norender"] = True; i += 1
        else:
            i += 1
    return a


def setup_render(res=1400):
    sc = bpy.context.scene
    try:
        sc.render.engine = 'BLENDER_EEVEE_NEXT'
    except Exception:
        sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = res
    sc.render.resolution_y = int(res * 1000 / 1400)
    sc.render.film_transparent = False
    w = sc.world or bpy.data.worlds.new("World")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.55, 0.6, 0.66, 1)
        bg.inputs[1].default_value = 1.2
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
    cam.location = Vector(target) + d * 80
    direction = (Vector(target) - cam.location).normalized()
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    sc.render.filepath = os.path.abspath(name) + '.png'
    try:
        bpy.ops.render.render(write_still=True)
    except Exception as e:
        print('[combo] render error', repr(e))
    print('[combo] ->', sc.render.filepath, 'exists', os.path.exists(sc.render.filepath))


DIRS = {
    'iso':   (0.75, -0.85, 0.45),
    'front': (0, -1, 0.16),
    'side':  (-1, -0.12, 0.2),
    'back':  (0.25, 1, 0.2),
    'top':   (0.05, -0.12, 1.0),
}


def dump(root, center, size):
    """不开渲染，只打印构件包围盒（看拼接把切口切在哪）。"""
    print('[dump] center', [round(v, 2) for v in center], 'size', [round(v, 2) for v in size])
    rows = []
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        ad = getattr(o, 'ACA_data', None)
        t = (getattr(ad, 'aca_type', '') or '') if ad is not None else ''
        pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
        mn = [round(min(p[i] for p in pts), 2) for i in range(3)]
        mx = [round(max(p[i] for p in pts), 2) for i in range(3)]
        coll = o.users_collection[0].name if o.users_collection else ''
        rows.append((mx[0] - mn[0], o.name, t, coll, mn, mx, len(o.data.vertices)))
    rows.sort(key=lambda r: -r[0])
    for r in rows[:30]:
        print('[dump] %-26s %-14s %-10s min%s max%s v=%d' % (r[1], r[2], r[3], r[4], r[5], r[6]))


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
        raise SystemExit('建建筑失败，模板名？' + args["template"])

    bpy.context.view_layer.update()

    setup_render(args.get('res', 1400))

    # 包围盒：只遍历本建筑层级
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
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c = (mn + mx) / 2
    size = mx - mn
    print('[combo] objects', len(seen), 'bbox', [round(v, 2) for v in mn], [round(v, 2) for v in mx])
    s = max(size.x, size.y) * 1.35
    dump(b, c, size)
    if args.get('norender'):
        return
    for v in [x.strip() for x in args["views"].split(',') if x.strip()]:
        shoot('%s-%s' % (args["img"], v), DIRS.get(v, DIRS['iso']), s, c)


if __name__ == '__main__':
    main()

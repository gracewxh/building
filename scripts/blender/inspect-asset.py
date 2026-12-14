"""查 acaAssets.blend 里的 bofeng_source 资产本体：尺寸 + 正视渲染。

  blender -b --python scripts/blender/inspect-asset.py -- <assetName> <out.png>
"""
import bpy
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
name = argv[0]
out = argv[1] if len(argv) > 1 else None
zoom = float(argv[2]) if len(argv) > 2 and argv[2] != '-' else None
off = [float(argv[3]), float(argv[4])] if len(argv) > 4 else [0.0, 0.0]

bpy.ops.wm.open_mainfile(filepath='D:/桌面/ACA建筑古韵/acaAssets.blend')

hits = [o for o in bpy.data.objects if name.lower() in o.name.lower()]
print('== 命中', [(o.name, o.type) for o in hits])
for o in hits:
    if o.type != 'MESH':
        continue
    print('  ', o.name, 'dims', [round(v, 4) for v in o.dimensions],
          'loc', [round(v, 3) for v in o.location],
          'rot', [round(v, 4) for v in o.rotation_euler],
          'verts', len(o.data.vertices), 'polys', len(o.data.polygons))
    # 局部包围盒
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for v in o.data.vertices:
        for i in range(3):
            mn[i] = min(mn[i], v.co[i])
            mx[i] = max(mx[i], v.co[i])
    print('   local bbox', [round(v, 4) for v in mn], [round(v, 4) for v in mx])

if out and hits:
    # 只留命中的网格，正视渲染（沿 -Y，即资产厚度方向看 XZ 面）
    keep = [o for o in hits if o.type == 'MESH']
    for o in list(bpy.context.scene.objects):
        if o.type == 'MESH' and o not in keep:
            bpy.data.objects.remove(o, do_unlink=True)
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in keep:
        for c in o.bound_box:
            p = o.matrix_world @ Vector(c)
            for i in range(3):
                mn[i] = min(mn[i], p[i])
                mx[i] = max(mx[i], p[i])
    size = mx - mn
    ctr = (mn + mx) / 2
    print('world bbox', [round(v, 3) for v in mn], [round(v, 3) for v in mx])
    axis = 'xyz'[min(range(3), key=lambda i: size[i])]
    print('thin axis', axis)

    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = zoom if zoom else max(size.x, size.y, size.z) * 1.05
    cam = bpy.data.objects.new('cam', cam_data)
    bpy.context.scene.collection.objects.link(cam)
    dirs = {'x': Vector((1, 0, 0)), 'y': Vector((0, 1, 0)), 'z': Vector((0, 0, 1))}
    plane = {'x': (Vector((0, 1, 0)), Vector((0, 0, 1))),
             'y': (Vector((1, 0, 0)), Vector((0, 0, 1))),
             'z': (Vector((1, 0, 0)), Vector((0, 1, 0)))}[axis]
    ctr = ctr + plane[0] * off[0] + plane[1] * off[1]
    cam.location = ctr + dirs[axis] * max(size) * 4
    empty = bpy.data.objects.new('tgt', None)
    empty.location = ctr
    bpy.context.scene.collection.objects.link(empty)
    con = cam.constraints.new('TRACK_TO')
    con.target = empty
    con.track_axis = 'TRACK_NEGATIVE_Z'
    con.up_axis = 'UP_Y'
    bpy.context.scene.camera = cam

    scn = bpy.context.scene
    scn.render.engine = 'BLENDER_WORKBENCH'
    scn.display.shading.light = 'STUDIO'
    scn.display.shading.color_type = 'SINGLE'
    scn.display.shading.single_color = (0.6, 0.28, 0.18)
    scn.render.resolution_x = 1400
    scn.render.resolution_y = 950
    scn.render.filepath = out
    bpy.ops.render.render(write_still=True)
    print('wrote', out)

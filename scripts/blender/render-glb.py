"""把导出的博缝板 glb 渲染成正视图，用来看两端造型。

  blender -b --python scripts/blender/render-glb.py -- <glb> <out.png> [轴]

轴：x = 从 +X 看（山面正视）、y、z；默认自动挑最薄的轴。
"""
import bpy
import sys
import math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
glb = argv[0]
out = argv[1]
axis = argv[2] if len(argv) > 2 else None
zoom = float(argv[3]) if len(argv) > 3 and argv[3] != '-' else None
off = [float(argv[4]), float(argv[5])] if len(argv) > 5 else [0.0, 0.0]

# 清空
bpy.ops.wm.read_homefile(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)

objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not objs:
    raise SystemExit('no mesh')

# 合并包围盒（世界坐标）
mn = Vector((1e9, 1e9, 1e9))
mx = Vector((-1e9, -1e9, -1e9))
for o in objs:
    for c in o.bound_box:
        p = o.matrix_world @ Vector(c)
        for i in range(3):
            mn[i] = min(mn[i], p[i])
            mx[i] = max(mx[i], p[i])
size = mx - mn
ctr = (mn + mx) / 2
print('bbox min', [round(v, 3) for v in mn])
print('bbox max', [round(v, 3) for v in mx])
print('size', [round(v, 3) for v in size])

# 默认沿最薄的轴看
if axis is None:
    axis = 'xyz'[min(range(3), key=lambda i: size[i])]
print('view axis', axis, 'verts',
      sum(len(o.data.vertices) for o in objs))

cam_data = bpy.data.cameras.new('cam')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = zoom if zoom else max(size.x, size.y, size.z) * 1.08
cam = bpy.data.objects.new('cam', cam_data)
bpy.context.scene.collection.objects.link(cam)

d = max(size) * 4
dirs = {
    'x': Vector((1, 0, 0)),
    'y': Vector((0, 1, 0)),
    'z': Vector((0, 0, 1)),
}
# 视角平面的两根轴（用于局部放大时平移取景中心）
plane = {'x': (Vector((0, 1, 0)), Vector((0, 0, 1))),
         'y': (Vector((1, 0, 0)), Vector((0, 0, 1))),
         'z': (Vector((1, 0, 0)), Vector((0, 1, 0)))}[axis]
ctr = ctr + plane[0] * off[0] + plane[1] * off[1]
cam.location = ctr + dirs[axis] * d
# 让相机看 -axis 方向：用 track-to 约束到空物体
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
scn.display.shading.single_color = (0.55, 0.25, 0.15)
scn.display.shading.show_backface_culling = False
scn.render.film_transparent = False
scn.render.resolution_x = 1400
scn.render.resolution_y = 950
scn.render.filepath = out
print('cam', [round(v,2) for v in cam.location], 'target', [round(v,2) for v in empty.location], 'ortho', cam_data.ortho_scale)
bpy.ops.render.render(write_still=True)
print('wrote', out)

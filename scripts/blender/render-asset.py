"""
隔离渲染单个资产，确认几何形状。

  "D:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      --python scripts/blender/render-asset.py -- <对象名> <输出.png> [源.blend]

约定：世界坐标 Z-up，相机从 +X+Y 斜上方看，正交投影，自动按包围盒取景。
"""
import bpy
import os
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
obj_name, out_path = argv[0], argv[1]
blend = argv[2] if len(argv) > 2 else 'D:/桌面/ACA建筑古韵/acaAssets.blend'

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

bpy.ops.wm.open_mainfile(filepath=blend)
bpy.ops.object.mode_set(mode='OBJECT')

obj = bpy.data.objects.get(obj_name)
if obj is None:
    raise SystemExit('找不到对象: %s' % obj_name)

# DROP_BEAM=1：摘掉柱头科 mesh 里烘死的挑尖梁，只看斗栱本体（与导出同一条代码）
if os.environ.get('DROP_BEAM') == '1':
    from dg_beam import drop_baked_beam

    n = drop_baked_beam(obj)
    print('DROP_BEAM 删除 %d 顶点' % n)

# 只留目标对象
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.object.select_all(action='INVERT')
bpy.ops.object.delete(use_global=False)
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)

# 包围盒（世界坐标，含 modifier）
dg = bpy.context.evaluated_depsgraph_get()
ob = obj.evaluated_get(dg)
me = ob.to_mesh()
pts = [ob.matrix_world @ v.co for v in me.vertices]
minv = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
maxv = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
c = (minv + maxv) / 2
size = maxv - minv
print('BBOX min', [round(v, 3) for v in minv], 'max', [round(v, 3) for v in maxv], 'size', [round(v, 3) for v in size])
ob.to_mesh_clear()

# 相机：从 (+1.6, +2.2, +1.1) 方向看，正交
cam_data = bpy.data.cameras.new('cam')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = max(size.x, size.y, size.z) * 1.5
cam = bpy.data.objects.new('cam', cam_data)
bpy.context.scene.collection.objects.link(cam)
d = Vector((0.35, -2.4, 0.55)).normalized()
cam.location = c + d * 20
# 让相机朝 -Z 看向中心
direction = (c - cam.location).normalized()
cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
bpy.context.scene.camera = cam

# 灯光 + 世界
sun = bpy.data.lights.new('sun', 'SUN')
sun.energy = 3.0
sun_obj = bpy.data.objects.new('sun', sun)
sun_obj.rotation_euler = (0.9, 0.2, 0.7)
bpy.context.scene.collection.objects.link(sun_obj)
bpy.context.scene.world = bpy.data.worlds.new('w') if not bpy.context.scene.world else bpy.context.scene.world
bpy.context.scene.world.color = (0.55, 0.6, 0.65)

bpy.context.scene.render.engine = 'BLENDER_WORKBENCH'
for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'BLENDER_WORKBENCH'):
    try:
        bpy.context.scene.render.engine = eng
        break
    except Exception:
        continue
bpy.context.scene.render.resolution_x = 900
bpy.context.scene.render.resolution_y = 700
bpy.context.scene.render.film_transparent = False
bpy.context.scene.render.filepath = out_path
bpy.ops.render.render(write_still=True)
print('RENDER_OK', out_path)

"""
从 acaAssets.blend 导出单个资产为 GLB。

用法（Blender 5.3，命令行）：
  blender.exe -b --factory-startup --python scripts/export-asset.py -- <对象名> <输出.glb> [源.blend]

处理：
  · 只导出目标对象（及其子对象）
  · 应用 location/rotation/scale，把几何烘到局部空间，原点保持对象原点
  · Blender Z-up -> glTF Y-up 由导出器转换
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
if len(argv) < 2:
    raise SystemExit('需要参数：对象名 输出路径 [源 blend]')

obj_name = argv[0]
out_path = argv[1]
blend = argv[2] if len(argv) > 2 else 'D:/桌面/ACA建筑古韵/acaAssets.blend'

bpy.ops.wm.open_mainfile(filepath=blend)

obj = bpy.data.objects.get(obj_name)
if obj is None:
    raise SystemExit('找不到对象: %s' % obj_name)

bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT')

# 目标对象 + 其子对象一起选中（资产可能是父子组合）
def select_tree(o):
    o.select_set(True)
    for c in o.children:
        select_tree(c)

select_tree(obj)
bpy.context.view_layer.objects.active = obj

# 烘变换：保证导出后几何以对象原点为局部原点
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

bpy.ops.export_scene.gltf(
    filepath=out_path,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_materials='EXPORT',
    export_cameras=False,
    export_lights=False,
)

print('EXPORT_OK %s -> %s' % (obj_name, out_path))

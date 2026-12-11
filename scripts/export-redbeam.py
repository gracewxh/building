"""
导出「纯红漆方梁」资产（金枋等只上红漆的构件）。

用法：
  blender.exe -b --factory-startup --python scripts/export-redbeam.py -- <输出.glb>

来源：源码 `mat.paint(obj, M_FANG_JIN)` 在 paintStyle='0'（金龙和玺）下映射到
`aData.mat_oilpaint`（漆.通用 = Paint.Red，Plastic007 红漆），
`texture.py:__paintMat` 对这类「简单平铺材质」统一走
`__setTileMat(uvType=CUBE, cubesize=2)` —— 即 **每 2m 一幅** 的立方投影。

所以这里造一根 2×1×1 的方梁（长轴 X），UV 用 cube_project(cube_size=2)，
导出后 base dim = [2, 1, 1]（glTF y-up：[长, 高, 厚]）。
运行时 `SolidAsset` 的 `tileLongAxisTexture` 按 `len/2` 设 repeat.x，
正好复现「每 2m 一幅」；厚度 / 高度方向吃亏在 v 不重复，红漆是无方向纹理，看不出。
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
if len(argv) < 1:
    raise SystemExit('需要参数：输出路径')

out_path = argv[0]
blend = 'D:/桌面/ACA建筑古韵/acaAssets.blend'

bpy.ops.wm.open_mainfile(filepath=blend)

# 方梁：长轴 X = 2m（= cubesize），Y = 厚，Z = 高
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
obj = bpy.context.active_object
obj.name = 'RedBeam.Solid'
obj.scale = (2.0, 1.0, 1.0)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

mat = bpy.data.materials.get('Paint.Red')
if mat is None:
    raise SystemExit('找不到材质 Paint.Red')
# 红漆只需要 Base Color（Plastic007 颜色图）。Normal / Roughness 两张 2K 图
# 在远处完全看不出，却把 GLB 撑到 3MB —— 断开后约 1.2MB。
# 直接改内存里的原材质：本脚本不 save_mainfile，不会污染源 blend，材质名也能保持 Paint.Red。
nt = mat.node_tree
for link in list(nt.links):
    if link.to_node.type == 'BSDF_PRINCIPLED' and link.to_socket.name in ('Normal', 'Roughness'):
        nt.links.remove(link)
obj.data.materials.append(mat)

# 立方投影，每 2m 一幅（与源码 __setTileMat(uvType.CUBE, cubesize=2) 一致）
bpy.context.view_layer.objects.active = obj
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.cube_project(cube_size=2.0)
bpy.ops.object.mode_set(mode='OBJECT')

# 几何平移到原点（中心）
me = obj.data
obj.location = (0.0, 0.0, 0.0)
me.update()

print('REDBEAM size=(%.3f, %.3f, %.3f) verts=%d uvs=%s'
      % (obj.dimensions.x, obj.dimensions.y, obj.dimensions.z,
         len(me.vertices), [l.name for l in me.uv_layers]))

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
print('EXPORT_OK -> %s' % out_path)

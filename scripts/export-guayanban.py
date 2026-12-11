"""
导出「挂檐板」资产（`Paint.FasciaBoard.Red`，贴图 `挂檐板.jpg`）。

用法：
  blender.exe -b --factory-startup --python scripts/export-guayanban.py -- <输出.glb>

来源：源码 `buildBalcony.py:__buildFloor` 的挂檐板，
`mat.paint(eaveObj, con.M_GUAYANBAN)` → `aData.mat_guayanban` → 材质
`Paint.FasciaBoard.Red`（深红底 + 金色如意卷草，图 1024×63）。

UV 口径（`texture.py:__paintFrontBack`）：
  UvUnwrap(type=CUBE, cubesize=对象高度=eaveH, correctAspect=True)
实测（W=8, H=0.4, cube_size=0.4）：前后檐面 u 跨度 1.2304 → 一幅 = 8/1.2304
= 6.5 m = (1024/63) × 0.4，即**每 `图片宽高比 × 板高` 米一幅**，v 正好一幅。
所以这里导一个 1×1×1 的立方体（每面 UV 0..1），运行时按
`repeat.x = 板长 / (图宽高比 × 板高)` 设重复。
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
if len(argv) < 1:
    raise SystemExit('需要参数：输出路径')
out_path = argv[0]

bpy.ops.wm.open_mainfile(filepath='D:/桌面/ACA建筑古韵/acaAssets.blend')

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
bpy.data.objects.remove  # noqa: B018  (占位，保持显式清理语义)

bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
obj = bpy.context.active_object
obj.name = 'GuayanBan.Solid'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

mat = bpy.data.materials.get('Paint.FasciaBoard.Red')
if mat is None:
    raise SystemExit('找不到材质 Paint.FasciaBoard.Red')

# 只要 Base Color（挂檐板.jpg）。Normal 是 Plastic007 的通用法线，远处看不出，
# 却会把 GLB 撑大好几 MB —— 断开链接，不 save_mainfile，源 blend 不受影响。
nt = mat.node_tree
for link in list(nt.links):
    if link.to_node.type == 'BSDF_PRINCIPLED' and link.to_socket.name in ('Normal', 'Roughness'):
        nt.links.remove(link)
obj.data.materials.append(mat)

# UV：Blender 默认立方体是「十字展开图」（每面只占 0..1 里的一小块），
# 直接导出会让贴图只采到一个子区域并被横向拉爆（实测变成一圈横条纹）。
# 这里按面重铺：每个面自己占满 0..1，u 沿该面的水平边、v 沿竖向边，
# 运行时再按 repeat.x 平铺（幅宽 = 图宽高比 × 板高）。
me = obj.data
uv = me.uv_layers.active or me.uv_layers.new(name='UVMap')
for poly in me.polygons:
    n = poly.normal
    coords = [me.vertices[me.loops[li].vertex_index].co for li in poly.loop_indices]
    if abs(n.z) > 0.9:
        pairs = [(c.x, c.y) for c in coords]   # 顶/底面
    else:
        pairs = [(c.x, c.z) for c in coords]   # 侧面：u 沿水平边，v 沿高度
    us = [p[0] for p in pairs]
    vs = [p[1] for p in pairs]
    du = (max(us) - min(us)) or 1.0
    dv = (max(vs) - min(vs)) or 1.0
    for li, (u0, v0) in zip(poly.loop_indices, pairs):
        uv.data[li].uv = ((u0 - min(us)) / du, (v0 - min(vs)) / dv)
me.update()
print('UV per face 0..1 done')

bpy.ops.export_scene.gltf(
    filepath=out_path,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_materials='EXPORT',
    export_cameras=False,
    export_lights=False,
    export_image_format='AUTO',
)
print('EXPORT_OK -> %s' % out_path)

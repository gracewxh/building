"""
导出「垂花柱」资产（`Hanging-Pillar`）。

用法：
  blender.exe -b --factory-startup --python scripts/export-hanging-pillar.py -- <输出.glb>

来源：源码 `buildFloor.py:1163-1230`
  · src = `aData.pillar_lift_source` = 资产库对象 `Hanging-Pillar`
  · **以顶部为原点**（`pillarZ = pillarHeight`，柱身向下悬垂）
  · 等比缩放 `pillarLiftScale = pd / src.dimensions.x`，
    长度 = `src.dimensions.z × scale`（pd=0.22 → 0.606 m）
  · 不做柱础/柱顶石；柱头彩画 `M_PILLAR_HEAD`

资产实测：dim 0.5996 × 0.5996 × 1.6509，bbox z ∈ [-1.651, 0]（顶部在 0）。
导出时把位置归零，保持「顶部原点」这一口径，运行时直接 `position.z = 柱顶标高`。
"""
import bpy
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
if len(argv) < 1:
    raise SystemExit('需要参数：输出路径')
out_path = argv[0]

bpy.ops.wm.open_mainfile(filepath='D:/桌面/ACA建筑古韵/acaAssets.blend')

src = bpy.data.objects.get('Hanging-Pillar')
if src is None:
    raise SystemExit('找不到对象 Hanging-Pillar')

# 只留垂花柱：删掉其它对象（避免 glb 里带一堆无关网格）
for o in list(bpy.data.objects):
    if o is not src and o.parent is None:
        bpy.data.objects.remove(o, do_unlink=True)

src.location = (0, 0, 0)
src.rotation_euler = (0, 0, 0)
src.scale = (1, 1, 1)
bpy.context.view_layer.update()

print('modifiers', [(m.name, m.type) for m in src.modifiers])
print('dim', [round(v, 4) for v in src.dimensions])

for o in bpy.data.objects:
    o.select_set(o is src)
bpy.context.view_layer.objects.active = src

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

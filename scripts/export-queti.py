"""
从 acaAssets.blend 导出雀替（短/中/长三个变体，单文件共享材质）为 GLB。

用法（Blender 5.3，命令行）：
  blender.exe -b --factory-startup --python scripts/export-queti.py [输出目录]

背景（见 src/core/spec/queti.ts 文件头）：
  queti_source = 对象 `Queti.auto`，由几何节点按「基础网格 X 跨度」在
  雀替.短 / 雀替.中 / 雀替.长 之间切换，并在雀替内侧端装上 `雀替插斗`。
  实测（dk = 0.08）：
    · 跨度 < 1.76 m  → 短，单侧长 0.6008 m
    · 1.76 ~ 2.31 m  → 中，单侧长 0.7367 m
    · ≥ 2.31 m       → 长，单侧长 0.9229 m
  雀替本体**不随开间拉伸**，外端钉在柱中心（±W/2），竖向 0 → −0.48 m（= 6DK）。

对每个变体：
  1. 复制 `Queti.auto`，把基础网格 X 跨度设成能触发该变体的宽度 W；
  2. 应用缩放、把几何节点 apply 进网格（基础网格只是 4 点占位面，不 apply 等于没改）；
  3. 删掉 x<0 的一半（中线处无面，可安全删点），沿 x 平移 −W/2，
     使**原点落在柱中心、雀替向内（局部 −X）伸出**；
  4. 三个变体一起导出成 queti.glb（共享材质/贴图，避免三份 2K 贴图）。

导出后每个变体是 GLTF scene 里的一个节点，名字 = 变体名（queti-short 等）。
"""
import bpy
import bmesh
import os
import sys

BLEND = 'D:/桌面/ACA建筑古韵/acaAssets.blend'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT_DIR = argv[0] if argv else os.path.join(ROOT, 'public', 'models')
os.makedirs(OUT_DIR, exist_ok=True)

# (节点名, 触发宽度 W 米)
VARIANTS = [('queti-short', 1.2), ('queti-mid', 2.0), ('queti-long', 3.0)]

bpy.ops.wm.open_mainfile(filepath=BLEND)
src = bpy.data.objects.get('Queti.auto')
if src is None:
    raise SystemExit('找不到对象 Queti.auto')

coll = src.users_collection[0]
made = []

for name, width in VARIANTS:
    obj = src.copy()
    obj.data = src.data.copy()
    obj.name = name
    obj.data.name = name
    coll.objects.link(obj)

    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    obj.dimensions.x = width
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.x < -1e-6], context='VERTS')
    for v in bm.verts:
        v.co.x -= width / 2.0
    bm.to_mesh(me)
    bm.free()
    me.update()

    xs = [v.co.x for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    print('BAKED %-12s verts=%3d x[%.3f,%.3f] z[%.3f,%.3f]'
          % (name, len(me.vertices), min(xs), max(xs), min(zs), max(zs)))
    # 源资产在 blend 里的世界位置（x≈−15.5、y≈−2.26、z≈0.45）会留在对象变换里，
    # 上面已经把几何归一到「原点=柱中心」，这里必须把对象变换清零，否则
    # 每件雀替都会被平移十几米。
    obj.location = (0.0, 0.0, 0.0)
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)
    made.append(obj)

# 原始占位对象不导出
bpy.data.objects.remove(src, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
for o in made:
    o.select_set(True)
bpy.context.view_layer.objects.active = made[0]

out = os.path.join(OUT_DIR, 'queti.glb')
bpy.ops.export_scene.gltf(
    filepath=out,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_materials='EXPORT',
    export_cameras=False,
    export_lights=False,
)
print('EXPORT_OK -> %s' % out)

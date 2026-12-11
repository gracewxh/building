"""
导出一个「素面板类」资产为居中原点的 GLB（用于由额垫板 `Paint.BandPanel`）。

用法：
  blender.exe -b --factory-startup --python scripts/export-panel.py -- <对象名> <输出.glb> [center|top|end]

与 export-asset.py 的区别：源资产在 blend 里的世界位置（x≈−30、y≈−3）会被**清零**，
几何平移到原点 —— 这样运行时 base dim 就是资产的真实尺寸。
（export-asset.py 的 `transform_apply(location=True)` 实际没有把位移烘进网格，
导出的 accessor 仍是世界坐标，用它的资产必须在运行时另做补偿，见 Stage 的柱础/柱身。）

origin：
  · center（默认）几何以包围盒中心为原点 —— 适合「数据给的是中心点」的构件，
    如由额垫板 Plate.Grass（长 6.13 × 厚 0.08 × 高 0.16）
  · top  原点在**顶面中心**（x/y 居中、z 取最大）—— 适合「数据给的是顶面」的构件
  · end  原点在**长轴起端 + 顶面**（x 取最小、y 居中、z 取最大）—— 适合「数据给的
    是枋端 + 枋顶，构件从该点向外伸出」的构件，如霸王拳 Paint.Bawangquan。

  ⚠ 霸王拳**必须**用 end：源码 `__drawBWQ` 给的局部坐标是 `(±L/2, 0, H/2)`，
    即以额枋端头（柱中线）为原点向外长 1D；源资产本身也正好是「平口在 x=0、
    拳心在 x=+0.5」（顶点密度：起端 44 点平口、末端 666 点雕刻面）。
    若按 center 导，整件会沿长轴内移半个身长（0.192m），而柱半径只有 0.24m
    —— 霸王拳被柱子整个吞掉，看起来就是「方向反了、跑柱子里面」。
"""
import bpy
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
if len(argv) < 2:
    raise SystemExit('需要参数：对象名 输出路径 [源 blend]')

obj_name, out_path = argv[0], argv[1]
origin_mode = 'center'
blend = 'D:/桌面/ACA建筑古韵/acaAssets.blend'
for extra in argv[2:]:
    if extra in ('center', 'top', 'end'):
        origin_mode = extra
    else:
        blend = extra

bpy.ops.wm.open_mainfile(filepath=blend)
obj = bpy.data.objects.get(obj_name)
if obj is None:
    raise SystemExit('找不到对象: %s' % obj_name)

bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# 几何平移：长轴 X 的锚点由 origin 模式决定，Y 恒居中，Z 取中心或顶面
me = obj.data
xs = [v.co.x for v in me.vertices]
ys = [v.co.y for v in me.vertices]
zs = [v.co.z for v in me.vertices]
c = Vector((
    min(xs) if origin_mode == 'end' else (min(xs) + max(xs)) / 2,
    (min(ys) + max(ys)) / 2,
    max(zs) if origin_mode in ('top', 'end') else (min(zs) + max(zs)) / 2,
))
for v in me.vertices:
    v.co -= c
me.update()
obj.location = (0.0, 0.0, 0.0)

print('PANEL %s origin=%s size=(%.4f, %.4f, %.4f) verts=%d'
      % (obj_name, origin_mode, max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs), len(me.vertices)))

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

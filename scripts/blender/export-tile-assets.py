# -*- coding: utf-8 -*-
"""
export-tile-assets.py — 导出瓦件 / 脊件资产为**单个** GLB（瓦作渲染层用）

为什么不用 export-solid-assets.py：
  那个脚本按「长轴 → X、横截面 1×1」归一化，适合檩/椽/枋这类杆件；
  瓦件是**片状/异形**（瓦当带纹样、滴水带如意边），不能重新定向或压扁，
  只能保持 blend 里的原始朝向与尺寸。

这里做的变换只有两件：
  ① 脱离父级（资产都挂在一个背景空物体下），保留世界位置；
  ② 把几何平移到「资产原点 = (0,0,0)」，其余一律不动。
     因为 `buildRooftile.__setTile` 的矩阵位移直接落在对象原点：
       · 板瓦 / 筒瓦  原点在瓦的**近端**，几何向 +Y 伸出（格子从前向后铺）
       · 瓦当 / 滴水  原点也在近端，几何向 −Y 伸出（挂在檐口第一行）
     几何相对原点的偏移原样保留，运行时只要 scale(tileScale) 就还原。

为什么合成**一个** GLB 而不是 13 个：
  每个资产都引用同一套琉璃釉面贴图。分开导 = 同一张图打包 13 份
  （实测 13 × 3.8 MB = 53 MB）；合成一个文件后贴图只存一次。
  材质槽每个资产留一个，运行时按 `bData.tile_color` 克隆材质并改 color ——
  等价于源码的 `mat.setGlazeStyle`。

用法：
  blender -b --factory-startup --python scripts/blender/export-tile-assets.py -- \
      <源.blend> <输出.glb>
"""
import bpy
import os
import sys
from mathutils import Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) < 2:
    raise SystemExit("需要参数：源.blend 目标.glb")
blend, out_path = argv[0], argv[1]

ASSETS = [
    ("tile_flat", "Flat-Tile"),
    ("tile_circular", "Circular-Tile"),
    ("tile_eave", "Eave-Tile"),
    ("tile_drip", "Drip-Tile"),
    ("ridge_top", "Ridge-Top"),
    ("ridge_back", "Ridge-Back"),
    ("ridge_front", "Ridge-Front"),
    ("ridge_end", "Ridge-End"),
    ("ridge_chiwen", "Chiwen"),
    ("ridge_corner_chiwen", "CornerChiwen"),
    ("ridge_baoding", "PagodaTop"),
    ("ridge_chuishou", "VerticalRidgeBeast"),
    ("ridge_taoshou", "CornerDrainBeast"),
    # 跑兽：仙人 + 龙 / 凤 / 狮子 / 海马 / 天马 / 狎鱼 / 狻猊 / 獬豸 / 斗牛 / 行什
    # 索引顺序即源码 `paoshou_0_source … paoshou_10_source`，不能重排：
    # `__buildPaoshou` 按「第 n 只骑在第 n 个脊筒上」取模型（体量依次递减）。
    ("paoshou_0", "0-Immortal"),
    ("paoshou_1", "1-Dragon"),
    ("paoshou_2", "2-Phoenix"),
    ("paoshou_3", "3-Lion"),
    ("paoshou_4", "4-SeaHorse"),
    ("paoshou_5", "5-HeavenlyHorse"),
    ("paoshou_6", "6-xiayu"),
    ("paoshou_7", "7-Suanni"),
    ("paoshou_8", "8-Xiezhi"),
    ("paoshou_9", "9-Douniu"),
    ("paoshou_10", "10-Hangshi"),
]

os.makedirs(os.path.dirname(out_path), exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=blend)
bpy.ops.object.mode_set(mode="OBJECT")

kept = []
for key, obj_name in ASSETS:
    src = bpy.data.objects.get(obj_name)
    if src is None:
        print("SKIP 找不到对象:", obj_name)
        continue
    dup = src.copy()
    dup.data = src.data.copy()
    bpy.context.collection.objects.link(dup)
    dup.name = key
    bpy.context.view_layer.update()
    world = src.matrix_world.copy()
    dup.parent = None
    dup.matrix_world = world

    bpy.ops.object.select_all(action="DESELECT")
    dup.select_set(True)
    bpy.context.view_layer.objects.active = dup
    bpy.context.view_layer.update()
    origin = dup.matrix_world.translation.copy()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.context.view_layer.update()

    mesh = dup.data
    # 以资产原点为 (0,0,0)：`__setTile` 的矩阵位移 = 瓦的定位点
    mesh.transform(Matrix.Translation(-origin))
    # 材质槽：
    #   普通资产合并成一个 Glaze.* 槽（多槽只会让实例多 draw call）；
    #   端头瓦（WADANG/瓦当 Eave-Tile、滴水 Drip-Tile、端头盘子 Ridge-End）例外 ——
    #   它们的端头面用第 2 个材质槽 EndTile.*，那张 tile_end_color/normal 贴图
    #   才是团龙 / 双龙浮雕纹样的来源（源码 texture.py 的 glazeList2 双材质）。
    #   合并成单槽会把龙纹换成 Glaze 石材贴图，檐口就变素面。必须保留双槽。
    KEEP_ENDTILE = {"tile_eave", "tile_drip", "ridge_end"}
    if key in KEEP_ENDTILE:
        # 只留黄/绿/灰/蓝/紫 5 套里第一套的两槽（Glaze.Yellow + EndTile.Yellow）；
        # 运行时按 tile_color 克隆改色，等价于源码 __replaceSlot 切色号。
        keep = [m for m in mesh.materials if m and ".Yellow" in m.name][:2]
        if len(keep) == 2:
            # 必须先记下面→是否端头的标记：materials.clear() 会把面索引重置成 0
            old_mats = list(mesh.materials)
            is_end = [
                old_mats[p.material_index].name.startswith("EndTile")
                if p.material_index < len(old_mats) else False
                for p in mesh.polygons
            ]
            mesh.materials.clear()
            for m in keep:
                mesh.materials.append(m)
            for p, end in zip(mesh.polygons, is_end):
                p.material_index = 1 if end else 0
    elif len(mesh.materials) > 1:
        keep = mesh.materials[0]
        mesh.materials.clear()
        mesh.materials.append(keep)
        for p in mesh.polygons:
            p.material_index = 0
    mesh.update()

    lo = [min(v.co[i] for v in mesh.vertices) for i in range(3)]
    hi = [max(v.co[i] for v in mesh.vertices) for i in range(3)]
    print("  BBOX", key, [round(v, 4) for v in lo], "->", [round(v, 4) for v in hi],
          "verts", len(mesh.vertices))
    kept.append(dup)

bpy.ops.object.select_all(action="DESELECT")
for ob in kept:
    ob.select_set(True)
bpy.context.view_layer.objects.active = kept[0]

bpy.ops.export_scene.gltf(
    filepath=out_path,
    export_format="GLB",
    use_selection=True,
    export_apply=False,
    # 保持 blender 局部坐标（x=宽 / y=瓦长 / z=厚）：`Stage.tsx` 的瓦件局部系
    # 就是这么定义的，glTF 默认的 yup 转换会把长轴搬到 Z 上，瓦会横躺。
    export_yup=False,
    # 保留资产材质 + 贴图：瓦的观感必须来自 blend，不能拿手写纯色顶替
    export_materials="EXPORT",
    export_cameras=False,
    export_lights=False,
)
print("EXPORT_OK", out_path, "size", round(os.path.getsize(out_path) / 1e6, 2), "MB")

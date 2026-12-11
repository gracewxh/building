# -*- coding: utf-8 -*-
"""
从 acaAssets.blend 导出檩 / 椽 / 飞椽 / 枋 / 角梁 单元件资产为 GLB，供 web 端资产化渲染。

背景：
  ACA 源码里这类构件不是 addCube 画的，而是 addObject(资产) 再按 data 层给出的
  location / rotation / dimensions 摆放 —— 资产自带彩画贴图（绿/金/龙纹），
  之前 web 端用程序化圆柱/方柱替代，视觉与源码不符。本脚本把 ACA 资产原样导出。

归一化约定（关键）：
  导出后几何满足「长轴 = glTF X、居中于原点、横截面 1×1」，
  这样运行时只需 clone + scale(golden.dim) + location/rotation 即可精确还原。
  做法：apply object 变换与修改器 → 自动测实际顶点 bbox 的最长轴 → 旋转到 X → 居中。
  绝不靠手工指定长轴（Paint.Rafter 带 rotX90+scale、Paint.Purlin 带 rotZ90，
  手工判定极易出错，见首次导出长轴跑到 Z 的教训）。

输出：public/models/solid/<key>.glb

用法：
  "D:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      --python scripts/blender/export-solid-assets.py -- <源.blend> <输出目录>
"""
import bpy
import math
import os
import sys
from mathutils import Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) < 2:
    raise SystemExit("需要参数：源.blend 输出目录")
blend, out_dir = argv[0], argv[1]

ASSETS = [
    ("purlin",       "Paint.Purlin"),
    ("rafter",       "Paint.Rafter"),
    ("flyrafter",    "Paint.FlyRafter"),
    ("fang_big",     "Paint.Fang.Big"),
    ("fang_small",   "Paint.Fang.Small"),
    ("cornerbeam",   "CornerRafter"),
    ("ccfang",       "Cross-Tie-Beam"),
    ("pingbanfang",  "Pingban-Fang.Dragon"),
    ("cornerbeam_s", "Paint.samll-corner-rafter"),
]

os.makedirs(out_dir, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=blend)
bpy.ops.object.mode_set(mode="OBJECT")


def normalize_to_x(obj):
    """把 obj 的几何归一到：最长轴 = X，居中原点。直接改复制后的 mesh 顶点。"""
    mesh = obj.data
    # apply 修改器（GN 等）——必须在读顶点前做，否则读到的是基础网格
    for mod in list(obj.modifiers):
        try:
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception as e:  # noqa: BLE001
            print("WARN modifier_apply 失败 %s: %s" % (mod.name, e))
    pts = [v.co.copy() for v in mesh.vertices]
    if not pts:
        return
    spans = [
        max(p[i] for p in pts) - min(p[i] for p in pts)
        for i in range(3)
    ]
    longest = max(range(3), key=lambda i: spans[i])
    if longest == 1:      # Y -> X（绕 Z 转 -90°）
        rot = Matrix.Rotation(-math.pi / 2, 4, "Z")
    elif longest == 2:    # Z -> X（绕 Y 转 +90°）
        rot = Matrix.Rotation(math.pi / 2, 4, "Y")
    else:
        rot = Matrix.Identity(4)
    pts = [rot @ p for p in pts]
    # 居中（长轴与断面都居中；运行时按 dim 精确还原位置）
    ctr = [
        (min(p[i] for p in pts) + max(p[i] for p in pts)) / 2
        for i in range(3)
    ]
    for v, p in zip(mesh.vertices, pts):
        v.co = (p.x - ctr[0], p.y - ctr[1], p.z - ctr[2])
    mesh.update()
    print("  normalize spans=%s longest=%d -> X" % (
        [round(s, 3) for s in spans], longest))


for key, obj_name in ASSETS:
    src = bpy.data.objects.get(obj_name)
    if src is None:
        print("SKIP 找不到对象:", obj_name)
        continue
    dup = src.copy()
    dup.data = src.data.copy()
    bpy.context.collection.objects.link(dup)
    dup.name = "__export_" + key

    bpy.ops.object.select_all(action="DESELECT")
    dup.select_set(True)
    bpy.context.view_layer.objects.active = dup
    # apply object 变换（loc/rot/scale）——对 mesh 顶点直接生效
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # 归一化长轴 + 居中
    normalize_to_x(dup)

    out_path = os.path.join(out_dir, key + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_apply=False,   # 已在上面手动 apply 全部变换/修改器
        export_yup=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
    )
    print("EXPORT_OK", key, "<-", obj_name, "->", out_path)

print("ALL_DONE")

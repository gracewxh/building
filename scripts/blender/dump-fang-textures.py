# -*- coding: utf-8 -*-
"""
从 acaAssets.blend 导出 8 张额枋彩画贴图（`Paint.Fang.Big/Small` 的 8 个材质槽）。

背景（docs/55）：
  源码 `texture.__setFangMat` 按开间长度选 XL/L/M/S 四档图，再按明间/次间选正色/异色，
  每根枋 `UvUnwrap(CUBE, scaleToBounds=True)` 铺满一整幅。
  但 `Paint.Fang.Big` 导成 GLB 时只带出槽 0（XL），其余 7 档贴图拿不到，
  于是 Web 端只能一张图重复平铺 —— 与源码不符。

本脚本把 8 张彩画本体图（跳过 1024×1024 的皮革法线图）原样导出为 PNG，
运行时按 `fangSlotOf` 选图。

输出：public/textures/fang/fang_{xl,l,m,s}{,_alt}.png

用法：
  blender -b --factory-startup --python scripts/blender/dump-fang-textures.py -- \
      <源.blend> <输出目录>
"""
import bpy
import os
import sys

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) < 2:
    raise SystemExit("需要参数：源.blend 输出目录")
blend, out_dir = argv[0], argv[1]

MATS = [
    ("Paint.Fang.XL", "xl"),
    ("Paint.Fang.L", "l"),
    ("Paint.Fang.M", "m"),
    ("Paint.Fang.S", "s"),
    ("Paint.Fang.Alt.XL", "xl_alt"),
    ("Paint.Fang.Alt..L", "l_alt"),
    ("Paint.Fang.Alt..M", "m_alt"),
    ("Paint.Fang.Alt..S", "s_alt"),
]

bpy.ops.wm.open_mainfile(filepath=blend)
os.makedirs(out_dir, exist_ok=True)

for mat_name, tag in MATS:
    mat = bpy.data.materials.get(mat_name)
    if mat is None or not mat.use_nodes:
        print("SKIP 找不到材质:", mat_name)
        continue
    # 彩画本体 = 该材质里最宽的图；1024×1024 的是 Plastic 皮革法线
    best = None
    for n in mat.node_tree.nodes:
        if n.type != 'TEX_IMAGE' or n.image is None:
            continue
        w, h = n.image.size
        if (w, h) == (1024, 1024):
            continue
        if best is None or w > best[1][0]:
            best = (n.image, (w, h))
    if best is None:
        print("SKIP 找不到贴图:", mat_name)
        continue
    img, size = best
    out_path = os.path.join(out_dir, "fang_%s.png" % tag)
    img.filepath_raw = out_path
    img.file_format = 'PNG'
    img.save()
    print("EXPORT_OK", tag, "<-", img.name, size, "->", out_path)

print("ALL_DONE")

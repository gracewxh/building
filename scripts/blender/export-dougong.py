"""
从 acaAssets.blend 批量导出斗栱资产（柱头科 / 平身科 / 角科 × 6 档）。

用法：
  "D:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      --python scripts/blender/export-dougong.py -- <源.blend> <assets-index.json> <输出目录>

对象名与档位映射直接读 `docs/data/assets/assets-index.json`（key 前缀 dg_pillar_ /
dg_fillgap_ / dg_corner_，后缀是档名），避免手抄 18 个中文对象名出错。

输出命名：`<kind>-<style>.glb`，style 是 DOGONG_TABLE 的下标（0 一斗三升 … 5 宋-四铺作），
与 `src/core/spec/dougong.ts` 的 `DOUGONG_TABLE` 顺序一致。
"""
import bpy
import json
import os
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
if len(argv) < 3:
    raise SystemExit('需要参数：源.blend assets-index.json 输出目录')
blend, index_path, out_dir = argv[0], argv[1], argv[2]

# 与 src/core/spec/dougong.ts 的 DOUGONG_TABLE 顺序严格一致
NAMES = ['一斗三升', '斗口单昂', '单翘单昂', '斗口重昂', '单翘重昂', '宋-四铺作']
GROUPS = {'dg_fillgap_': 'fillgap', 'dg_corner_': 'corner', 'dg_pillar_': 'pillar',
          # 平坐专用斗栱（比屋面那套矮一层，源码 roof_style=9 时替换 dg_*_source）。
          # 源码 buildDougong.py:470 把角科切成 dg_balcony_corner_source，
          # golden2 的平坐样本四角各有 1 朵，资产库也有「角科.平坐」。
          'dg_balcony_fillgap_': 'balcony-fillgap',
          'dg_balcony_pillar_': 'balcony-pillar',
          'dg_balcony_corner_': 'balcony-corner'}

with open(index_path, encoding='utf-8') as f:
    assets = json.load(f)['assets']

jobs = []
for key, v in assets.items():
    for pref, kind in GROUPS.items():
        if not key.startswith(pref):
            continue
        nm = key[len(pref):]
        if nm in NAMES:
            jobs.append((kind, NAMES.index(nm), v['obj']))

# 只导单翘单昂（style=2）时可用环境变量限制，方便快速跑通链路
only = os.environ.get('DG_ONLY_STYLE')
if only is not None:
    jobs = [j for j in jobs if j[1] == int(only)]

print('待导出 %d 个对象' % len(jobs))
os.makedirs(out_dir, exist_ok=True)

bpy.ops.wm.open_mainfile(filepath=blend)
bpy.ops.object.mode_set(mode='OBJECT')

def set_gn_input(mod, input_name, value):
    """照抄 ACA utils.setGN_Input（utils.py:2343，Blender 5.2+ 走 properties.inputs）"""
    ident = mod.node_group.interface.items_tree[input_name].identifier
    if bpy.app.version >= (5, 2, 0):
        try:
            getattr(mod.properties.inputs, ident).value = value
        except (AttributeError, TypeError):
            mod.properties.inputs[ident] = value
    else:
        mod[ident] = value


for kind, style, obj_name in sorted(jobs, key=lambda j: (j[0], j[1])):
    obj = bpy.data.objects.get(obj_name)
    if obj is None:
        print('SKIP 找不到对象: %s' % obj_name)
        continue

    bpy.ops.object.select_all(action='DESELECT')

    # 只选目标对象**本身**，不递归子对象。
    # 柱头科资产下挂着 井口枋 / 外拽枋 / 挑檐枋 / 栱垫板 / 正心枋×3 / 里拽枋 共 8 个枋子，
    # 它们在源码里只是**模板**：真正的枋子由 `__buildDGFangbyBuilding`（按栋通长）和
    # `__buildDGFangbyRoom`（按间拉伸）另起循环生成，长度要跟着面阔/进深变。
    # 若连子对象一起导出，每朵斗栱都会自带一份 0.88 m 的短枋，接不上也压不住。
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # 柱头科本体里烘着一根**挑尖梁**（源码 `__buildPillarDG:410-417` 每朵按
    # tailExtend 设 `dgPillarGN.Length`）。梁不是要摘掉，而是**保留**：
    # 梁头（带卷杀 / 台阶的那段）跟斗栱本体是一套几何，拆开就再也对不上桁椀。
    # 做法跟源码的 GN 一致 —— 导出时把 Length 钉在资产的原始长度 1.6，
    # 运行时按每朵的 tail 把**梁尾那圈顶点**沿进深推到目标位置（见 Stage.tsx）。
    gn_len = None
    if kind in ('pillar', 'balcony-pillar'):
        gn = obj.modifiers.get('dgPillarGN')
        if gn is not None and gn.node_group is not None:
            gn.node_group = gn.node_group.copy()
            try:
                set_gn_input(gn, 'Length', 1.6)
                gn_len = 1.6
            except Exception as e:  # noqa: BLE001
                print('WARN 设 dgPillarGN.Length 失败: %s' % e)

    # 不做 transform_apply：斗栱资产是「斗栱本体 + 若干枋子」的父子结构，
    # 且多个对象共享同一个 mesh datablock（枋.大青 等），apply 会报
    # "Cannot apply to a multi user"。保留各自节点变换导出。

    out_path = os.path.join(out_dir, '%s-%d.glb' % (kind, style))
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
    print('EXPORT_OK %s -> %s (GN Length=%s)' % (obj_name, out_path, gn_len))

print('ALL_DONE')

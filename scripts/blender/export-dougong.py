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
GROUPS = {'dg_fillgap_': 'fillgap', 'dg_corner_': 'corner', 'dg_pillar_': 'pillar'}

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

# style -> 平身科斗栱的进深半宽（局部坐标，用来给柱头科裁梁）
FILLGAP_HALF = {}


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

    # 柱头科本体带「挑尖梁」，长度由 dgPillarGN 的 Length 输入控制
    # （源码 __buildPillarDG:410-417 每朵按 tailExtend 单独设）：
    #   · 廊间 → |net_y[1]−net_y[0]| − PD/4
    #   · 通檐 → y_total/2
    # 这个长度随建筑变化，烘死在资产里必然错。这里归零，只导「纯斗栱」；
    # 挑尖梁 / 抱头梁另作一根可拉伸的梁资产（见 docs/36 待办）。
    # 柱头科本体上挂着 dgPillarGN（把 mesh 里自带的一根「挑尖梁 / 抱头梁」拉长），
    # 源码 __buildPillarDG:410-417 每朵按 tailExtend 单独设 Length：
    #   · 廊间 → |net_y[1]−net_y[0]| − PD/4    · 通檐 → y_total/2
    # 梁长随建筑变，烘死必然错，而梁本身属于**梁架层**（buildBeam 那条链）。
    # 这里先把 Length 压到 0（源码里梁最短的状态），下面再按平身科的量把梁裁掉，
    # 只留纯斗栱。
    gn = obj.modifiers.get('dgPillarGN')
    gn_len = None
    if gn is not None and gn.node_group is not None:
        gn.node_group = gn.node_group.copy()
        try:
            set_gn_input(gn, 'Length', 0.0)
            gn_len = 0.0
        except Exception as e:  # noqa: BLE001
            print('WARN 设 dgPillarGN.Length 失败: %s' % e)


    # 不做 transform_apply：斗栱资产是「斗栱本体 + 若干枋子」的父子结构，
    # 且多个对象共享同一个 mesh datablock（枋.大青 等），apply 会报
    # "Cannot apply to a multi user"。保留各自节点变换导出，运行时用 Box3 归一。


    # 柱头科：mesh 里烘着一根「挑尖梁 / 抱头梁」（源码靠 dgPillarGN 的 Length 按建筑
    # 现算长度，静态导出必然错）。它不是靠 bisect 能裁干净的 —— 裁平面会连斗栱本体
    # 一起切断（一斗三升那一档只剩 0.26 m）。
    #
    # 实测（scripts/blender/probe-dg-pillar-parts.py）：梁是**独立连通分量**，
    # 进深跨度 2.0~2.76 m 且 y_max 恒为 +1.600；其余分量（斗、栱、昂、升）
    # 跨度都在 0.78 m 以内。所以按「跨度 > 1.0 m」整块切分，本体一点不碰。
    # 拆成两个 mesh：本体进 pillar-<style>.glb，梁单独进 pbeam-<style>.glb，
    # 梁由渲染层按 DgPlacement.tail 沿进深拉伸（梁长随建筑变，不能烘死）。
    beam_obj = None
    if kind == 'pillar':
        import bmesh

        gn = obj.modifiers.get('dgPillarGN')
        if gn is not None:
            obj.modifiers.remove(gn)

        src = obj.data

        def component_masks(mesh):
            """按连通分量切分，返回 (本体顶点下标集, 梁顶点下标集, 本体最长跨度)。"""
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bm.verts.ensure_lookup_table()
            seen = set()
            body_idx, beam_idx = set(), set()
            body_max = 0.0
            for seed in bm.verts:
                if seed.index in seen:
                    continue
                stack = [seed]
                comp = []
                seen.add(seed.index)
                while stack:
                    cur = stack.pop()
                    comp.append(cur.index)
                    for e in cur.link_edges:
                        o = e.other_vert(cur)
                        if o.index not in seen:
                            seen.add(o.index)
                            stack.append(o)
                ys = [bm.verts[i].co.y for i in comp]
                span = max(ys) - min(ys)
                if span > 1.0:
                    beam_idx.update(comp)
                else:
                    body_idx.update(comp)
                    body_max = max(body_max, span)
            bm.free()
            return body_idx, beam_idx, body_max

        def mesh_keep(src_mesh, keep):
            """复制 src_mesh 并删掉 keep 之外的顶点。"""
            out = src_mesh.copy()
            bm = bmesh.new()
            bm.from_mesh(out)
            bm.verts.ensure_lookup_table()
            kill = [v for v in bm.verts if v.index not in keep]
            if kill:
                bmesh.ops.delete(bm, geom=kill, context='VERTS')
            bm.to_mesh(out)
            bm.free()
            return out

        body_idx, beam_idx, body_max = component_masks(src)
        print('TRIM 柱头科 %s：本体 %d 顶点（最长 %.3f m）/ 挑尖梁 %d 顶点'
              % (obj_name, len(body_idx), body_max, len(beam_idx)))

        # 本体：去掉梁
        obj.data = mesh_keep(src, body_idx)

        # 挑尖梁：只留梁
        if beam_idx:
            beam_obj = bpy.data.objects.new(obj.name + '_beam', mesh_keep(src, beam_idx))
            bpy.context.scene.collection.objects.link(beam_obj)
            beam_obj.matrix_world = obj.matrix_world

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

    if kind == 'pillar' and beam_obj is not None:
        bpy.ops.object.select_all(action='DESELECT')
        beam_obj.select_set(True)
        bpy.context.view_layer.objects.active = beam_obj
        beam_path = os.path.join(out_dir, 'pbeam-%d.glb' % style)
        bpy.ops.export_scene.gltf(
            filepath=beam_path,
            export_format='GLB',
            use_selection=True,
            export_apply=True,
            export_yup=True,
            export_materials='EXPORT',
            export_cameras=False,
            export_lights=False,
        )
        print('EXPORT_OK BEAM %s -> %s' % (beam_obj.name, beam_path))
        bpy.data.objects.remove(beam_obj, do_unlink=True)

print('ALL_DONE')

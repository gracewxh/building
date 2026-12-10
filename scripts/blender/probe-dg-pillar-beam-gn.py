"""
探针：柱头科 dgPillarGN 的 Length 输入到底是什么语义。

要弄清两件事：
  1. Length 是「梁全长」还是「在烘焙长度上额外伸出的量」？
  2. 拉伸时哪一端不动（锚点）？—— 渲染层要靠这个锚点把梁摆到挑檐线上。

做法：对同一档柱头科，把 Length 依次设为若干值，逐次求值后量
「挑尖梁连通分量」（进深跨度 > 1.0 m 的那个分量）的局部 y/z 范围。

用法：
  "…/blender.exe" -b --factory-startup --python scripts/blender/probe-dg-pillar-beam-gn.py \
      -- <源.blend> <assets-index.json> [档名]
"""
import bmesh
import bpy
import json
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
if len(argv) < 2:
    raise SystemExit('需要参数：源.blend assets-index.json')
blend, index_path = argv[0], argv[1]
style_name = argv[2] if len(argv) > 2 else '单翘单昂'

with open(index_path, encoding='utf-8') as f:
    assets = json.load(f)['assets']

key = 'dg_pillar_' + style_name
if key not in assets:
    raise SystemExit('assets-index 里没有 %s' % key)
obj_name = assets[key]['obj']

bpy.ops.wm.open_mainfile(filepath=blend)
bpy.ops.object.mode_set(mode='OBJECT')

obj = bpy.data.objects.get(obj_name)
if obj is None:
    raise SystemExit('找不到对象 %s' % obj_name)

gn = obj.modifiers.get('dgPillarGN')
if gn is None:
    raise SystemExit('%s 上没有 dgPillarGN' % obj_name)
gn.node_group = gn.node_group.copy()
ident = gn.node_group.interface.items_tree['Length'].identifier

# 原始（未加 GN）mesh 的梁分量范围，作为基准
bm = bmesh.new()
bm.from_mesh(obj.data)
bm.verts.ensure_lookup_table()
seen = set()
base = []
for seed in bm.verts:
    if seed.index in seen:
        continue
    stack, comp = [seed], []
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
    if max(ys) - min(ys) > 1.0:
        zs = [bm.verts[i].co.z for i in comp]
        base.append((min(ys), max(ys), min(zs), max(zs)))
bm.free()
print('BASE 未加 GN：梁分量 y=%.4f..%.4f z=%.4f..%.4f' % base[0] if base else 'BASE 无梁分量')


def beam_range():
    """求值后（含 GN）再按连通分量取梁的范围。"""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    seen = set()
    found = []
    for seed in bm.verts:
        if seed.index in seen:
            continue
        stack, comp = [seed], []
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
        if max(ys) - min(ys) > 1.0:
            zs = [bm.verts[i].co.z for i in comp]
            found.append((min(ys), max(ys), min(zs), max(zs)))
    bm.free()
    ev.to_mesh_clear()
    return found


for length in (0.0, 1.0, 2.0, 3.2, 5.0):
    if bpy.app.version >= (5, 2, 0):
        getattr(gn.properties.inputs, ident).value = length
        back = getattr(gn.properties.inputs, ident).value
    else:
        gn[ident] = length
        back = gn.get(ident)
    bpy.context.view_layer.update()
    res = beam_range()
    if not res:
        print('LEN %.2f (读回 %s) -> 无梁分量' % (length, back))
        continue
    y0, y1, z0, z1 = res[0]
    print('LEN %.2f (读回 %s) -> y=%.4f..%.4f (跨 %.4f) z=%.4f..%.4f'
          % (length, back, y0, y1, y1 - y0, z0, z1))

print('PROBE_DONE')

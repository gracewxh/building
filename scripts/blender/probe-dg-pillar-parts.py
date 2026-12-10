# -*- coding: utf-8 -*-
"""
探测六档「柱头科」子件里的连通分量，用来识别「挑尖梁 / 抱头梁」。

这些梁在 acaAssets.blend 里是**烘进 mesh 的几何**（源码靠 dgPillarGN 的 Length
按建筑现算长度），因此导静态 GLB 必须把它们剔掉，否则柱头上会顶出一根长度
不对的大梁 —— 见 docs/36 §2.2、docs/37 §2。

用法：
  blender.exe -b --factory-startup --python scripts/blender/probe-dg-pillar-parts.py -- <blend>
"""
import sys
import bpy
import bmesh
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
BLEND = argv[0] if argv else 'D:/Acablinder/acaAssets.blend'

TARGETS = [
    '单翘单昂.平身科',
    '一斗三升.平身科',
    '一斗三升.柱头科',
    '斗口单昂.柱头科',
    '单翘单昂.柱头科',
    '斗口重昂.柱头科',
    '单翘重昂.柱头科',
    '四铺作插昂.柱头',
]

bpy.ops.wm.open_mainfile(filepath=BLEND)
dg = bpy.context.evaluated_depsgraph_get()
print('\n==== BLEND %s ====' % BLEND)

for name in TARGETS:
    obj = bpy.data.objects.get(name)
    if obj is None:
        print('MISS %s' % name)
        continue
    print('\n---- %s  root=(%.3f, %.3f, %.3f)' % (
        name, obj.matrix_world.translation.x, obj.matrix_world.translation.y,
        obj.matrix_world.translation.z))
    targets = ([obj] if obj.type == 'MESH' else []) + list(obj.children)
    for child in targets:
        ev = child.evaluated_get(dg)
        me = ev.to_mesh()
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        # 连通分量
        seen = set()
        comps = []
        for v in bm.verts:
            if v.index in seen:
                continue
            stack = [v]
            comp = []
            seen.add(v.index)
            while stack:
                cur = stack.pop()
                comp.append(cur)
                for e in cur.link_edges:
                    o = e.other_vert(cur)
                    if o.index not in seen:
                        seen.add(o.index)
                        stack.append(o)
            comps.append(comp)
        rows = []
        for comp in comps:
            ws = [child.matrix_world @ v.co for v in comp]
            mn = Vector((min(w.x for w in ws), min(w.y for w in ws), min(w.z for w in ws)))
            mx = Vector((max(w.x for w in ws), max(w.y for w in ws), max(w.z for w in ws)))
            rows.append((mx - mn, mn, mx, len(comp)))
        rows.sort(key=lambda r: r[0].y, reverse=True)
        print('  %-16s meshes=%d comps=%d' % (child.name, 1, len(rows)))
        for size, mn, mx, nv in rows[:6]:
            print('     size=(%6.3f,%6.3f,%6.3f)  y=[%7.3f,%7.3f]  z=[%6.3f,%6.3f]  verts=%d' % (
                size.x, size.y, size.z,
                mn.y - obj.matrix_world.translation.y, mx.y - obj.matrix_world.translation.y,
                mn.z - obj.matrix_world.translation.z, mx.z - obj.matrix_world.translation.z, nv))
        bm.free()
        ev.to_mesh_clear()

print('\nPROBE_DONE')

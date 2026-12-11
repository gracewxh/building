"""
探测 6 档柱头科资产：连通分量 + dgPillarGN 状态，找出「烘在 mesh 里的梁」在每一档的形态。

  blender -b --factory-startup --python scripts/blender/probe-dg-pillar.py -- <源.blend>
"""
import bpy
import bmesh
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
blend = argv[0] if argv else 'D:/桌面/ACA建筑古韵/acaAssets.blend'

bpy.ops.wm.open_mainfile(filepath=blend)
bpy.ops.object.mode_set(mode='OBJECT')

NAMES = ['一斗三升', '斗口单昂', '单翘单昂', '斗口重昂', '单翘重昂', '宋-四铺作']


def islands(bm):
    bm.verts.ensure_lookup_table()
    seen = set()
    comps = []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack = [v]
        seen.add(v.index)
        comp = []
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.link_edges:
                o = e.other_vert(cur)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
        comps.append(comp)
    return comps


for name in NAMES:
    obj = bpy.data.objects.get('%s.柱头科' % name) or bpy.data.objects.get('%s.柱头' % name)
    if obj is None:
        print('MISS %s' % name)
        continue
    mods = ['%s(%s)' % (m.name, m.type) for m in obj.modifiers]
    print('\n=== %s === verts=%d  dims=%.3f/%.3f/%.3f  mods=%s'
          % (obj.name, len(obj.data.vertices), *obj.dimensions, mods))
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    comps = islands(bm)
    comps.sort(key=lambda c: len(c), reverse=True)
    print('  raw islands=%d' % len(comps))
    for i, comp in enumerate(comps[:8]):
        xs = [v.co.x for v in comp]
        ys = [v.co.y for v in comp]
        zs = [v.co.z for v in comp]
        print('   %2d n=%4d x[%6.3f,%6.3f] y[%6.3f,%6.3f] dy=%.3f z[%6.3f,%6.3f]'
              % (i, len(comp), min(xs), max(xs), min(ys), max(ys),
                 max(ys) - min(ys), min(zs), max(zs)))
    bm.free()

    # 求值后的（GN 生效）形态
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    bm2 = bmesh.new()
    bm2.from_mesh(me)
    comps2 = islands(bm2)
    comps2.sort(key=lambda c: len(c), reverse=True)
    print('  eval islands=%d verts=%d' % (len(comps2), len(bm2.verts)))
    for i, comp in enumerate(comps2[:8]):
        xs = [v.co.x for v in comp]
        ys = [v.co.y for v in comp]
        zs = [v.co.z for v in comp]
        print('   %2d n=%4d x[%6.3f,%6.3f] y[%6.3f,%6.3f] dy=%.3f z[%6.3f,%6.3f]'
              % (i, len(comp), min(xs), max(xs), min(ys), max(ys),
                 max(ys) - min(ys), min(zs), max(zs)))
    bm2.free()
    ev.to_mesh_clear()
print('DONE')

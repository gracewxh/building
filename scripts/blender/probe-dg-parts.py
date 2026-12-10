"""
探测斗栱资产的连通分量：每个松散块的位置/尺寸，用来定位「多出来的那块斜板」。

  blender -b --factory-startup --python scripts/blender/probe-dg-parts.py -- <对象名>
"""
import bpy
import bmesh
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
obj_name = argv[0]
blend = argv[1] if len(argv) > 1 else 'D:/桌面/ACA建筑古韵/acaAssets.blend'

bpy.ops.wm.open_mainfile(filepath=blend)
bpy.ops.object.mode_set(mode='OBJECT')
obj = bpy.data.objects.get(obj_name)
if obj is None:
    raise SystemExit('找不到对象: %s' % obj_name)

me = obj.data
bm = bmesh.new()
bm.from_mesh(me)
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

comps.sort(key=lambda c: max(v.co.z for v in c), reverse=True)
print('连通分量 %d 个，总顶点 %d' % (len(comps), len(bm.verts)))
print('   顶点    x范围            y范围(进深)          z范围(高)')
for i, comp in enumerate(comps):
    xs = [v.co.x for v in comp]
    ys = [v.co.y for v in comp]
    zs = [v.co.z for v in comp]
    print(
        '%2d %5d  [%6.3f,%6.3f]  [%6.3f,%6.3f] dy=%5.3f  [%6.3f,%6.3f] dz=%5.3f'
        % (i, len(comp), min(xs), max(xs), min(ys), max(ys), max(ys) - min(ys),
           min(zs), max(zs), max(zs) - min(zs))
    )
bm.free()

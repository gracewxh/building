# -*- coding: utf-8 -*-
"""探针：量柱头科资产里烘死的那根桃尖梁（位置 / 出跳 / 断面）。

用法：
  blender -b --factory-startup --python scripts/blender/probe-dg-beam.py -- <acaAssets.blend>

输出每个子件的 name / type / 局部 location / 世界包围盒（米，局部坐标），
以及根对象（斗栱本体）的包围盒，用来看梁头伸到挑檐桁哪里。
"""
import bpy
import sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
blend = argv[0] if argv else 'D:/桌面/ACA建筑古韵/acaAssets.blend'
bpy.ops.wm.open_mainfile(filepath=blend)

TARGETS = [
    '单翘单昂.柱头科',
    '单翘重昂.柱头科',
    '斗口单昂.柱头科',
    '一斗三升.柱头科',
]


def world_bbox(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


for name in TARGETS:
    root = bpy.data.objects.get(name)
    if root is None:
        print('MISS %s' % name)
        continue
    mn, mx = world_bbox(root)
    print('')
    print('==== %s ====' % name)
    print('  根 bbox x[%.3f,%.3f] y[%.3f,%.3f] z[%.3f,%.3f]  origin=%s'
          % (mn.x, mx.x, mn.y, mx.y, mn.z, mx.z,
             tuple(round(v, 3) for v in root.location)))
    for c in root.children:
        cmn, cmx = world_bbox(c)
        print('  | %-26s %-8s loc=%s  bbox y[%.3f,%.3f] z[%.3f,%.3f] x[%.3f,%.3f]'
              % (c.name, c.type,
                 tuple(round(v, 3) for v in c.location),
                 cmn.y, cmx.y, cmn.z, cmx.z, cmn.x, cmx.x))
    # 根对象的 mesh 顶点，按 y 切片看断面（找出梁的轮廓）
    if root.type == 'MESH':
        mw = root.matrix_world
        vs = [mw @ v.co for v in root.data.vertices]
        print('  -- 根 mesh 顶点 %d --' % len(vs))
        # 只看 z 低于 0.9m（斗栱本体约 0.7-1.0m）的部分
        low = [v for v in vs if v.z < 0.95]
        if low:
            print('    z<0.95 的顶点 %d，y[%.3f,%.3f] z[%.3f,%.3f]'
                  % (len(low), min(v.y for v in low), max(v.y for v in low),
                     min(v.z for v in low), max(v.z for v in low)))
print('')
print('PROBE_BEAM_DONE')

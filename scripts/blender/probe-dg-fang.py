# -*- coding: utf-8 -*-
"""列出六档「柱头科」下的枋子模板：名称、局部定位、截面尺寸。

用法：
  blender -b --factory-startup --python probe-dg-fang.py -- <acaAssets.blend>

局部坐标基准：对象原点（斗栱底面 / 柱心 / 正心线），单位米 @DK=0.08。
"""
import sys
import bpy
from mathutils import Vector

argv = sys.argv
blend = argv[argv.index('--') + 1] if '--' in argv else 'D:/桌面/ACA建筑古韵/acaAssets.blend'
bpy.ops.wm.open_mainfile(filepath=blend)

STYLES = ['四铺作插昂']

for st in STYLES:
    name = st + '.柱头'
    obj = bpy.data.objects.get(name)
    if obj is None:
        print('SKIP', name)
        continue
    o = obj
    print('==== %s  dim=%s  dg_height=%s  dgExtend=%s  children=%d' % (
        name,
        tuple(round(v, 4) for v in o.dimensions),
        round(o.get('dg_height', -1), 4),
        round(o.get('dgExtend', o.get('dg_extend', -1)), 4),
        len(o.children)))
    # 对象原点是柱心/正心/底面：用 matrix_world 反算局部中心
    inv = o.matrix_world.inverted()
    for c in obj.children:
        bb = [inv @ (c.matrix_world @ Vector(v)) for v in c.bound_box]
        xs = [v.x for v in bb]
        ys = [v.y for v in bb]
        zs = [v.z for v in bb]
        print('  %-26s loc=(%7.3f,%7.3f,%7.3f) size=(%6.3f,%6.3f,%6.3f)' % (
            c.name.replace(st + '.', ''),
            (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2,
            max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)))
print('PROBE_DONE')

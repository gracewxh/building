# -*- coding: utf-8 -*-
"""
探测六个档位「柱头科」对象下的枋子子件。

buildDougong.buildDougong 里，枋子来源就是 `aData.dg_pillar_source.children`：
名字含「栱垫板」的走 __buildDGFangbyRoom（按间拉伸），其余走
__buildDGFangbyBuilding（通长 + 出梢）。所以子件清单 = FANG_TABLE 的真相。

用法：
  blender.exe -b --factory-startup --python scripts/blender/probe-dg-fang.py -- <blend>
"""
import sys
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
BLEND = argv[0] if argv else 'D:/桌面/ACA建筑古韵文件/acaAssets.blend'

# 与 assets-index.json 里 dg_pillar_* 的 obj 字段一致
TARGETS = [
    '一斗三升.柱头科',
    '斗口单昂.柱头科',
    '单翘单昂.柱头科',
    '斗口重昂.柱头科',
    '单翘重昂.柱头科',
    '四铺作插昂.柱头',
]

bpy.ops.wm.open_mainfile(filepath=BLEND)
print('\n==== BLEND %s ====' % BLEND)

for name in TARGETS:
    obj = bpy.data.objects.get(name)
    if obj is None:
        print('MISS %s' % name)
        continue
    dg = bpy.context.evaluated_depsgraph_get()
    root = obj.matrix_world.translation
    print('\n---- %s  root_loc=(%.3f, %.3f, %.3f)  children=%d' % (
        name, root.x, root.y, root.z, len(obj.children)))
    for c in obj.children:
        ev = c.evaluated_get(dg)
        corners = [c.matrix_world @ Vector(v) for v in ev.bound_box]
        mn = Vector((min(v.x for v in corners), min(v.y for v in corners), min(v.z for v in corners)))
        mx = Vector((max(v.x for v in corners), max(v.y for v in corners), max(v.z for v in corners)))
        loc = c.matrix_world.translation
        print('   %-14s loc=(%7.3f,%7.3f,%7.3f)  relY=%7.3f relZ=%7.3f  size=(%6.3f,%6.3f,%6.3f)  rotZ=%5.1f' % (
            c.name,
            loc.x, loc.y, loc.z,
            loc.y - root.y, loc.z - root.z,
            mx.x - mn.x, mx.y - mn.y, mx.z - mn.z,
            c.rotation_euler.z * 57.29578,
        ))

print('\nPROBE_DONE')

"""
探针：六档柱头科的「挑尖梁」连通分量在本体坐标系里的实测范围。

为什么要有这张表：梁长随建筑变（源码靠 dgPillarGN 的 Length 输入现算），
静态资产里必须烘一个长度。渲染层要以**檐外端为锚点**、按
`DgPlacement.tail`（正心线向内的伸出长度）把另一端拉伸到位，所以需要知道：
  · 檐外端在哪（局部 y 的最小值，负 = 檐外，见 dg-fang.ts 的 FangSpec.y 注释）
  · 室内端在哪（实测恒为 +1.600）
  · 梁的竖直范围（用来在检查脚本里核对梁没有穿到斗栱底面以下）

输出直接是 TS 常量片段，粘贴到 `src/core/spec/dg-beam.ts`。

用法：
  "…/blender.exe" -b --factory-startup --python scripts/blender/probe-dg-pbeam.py \
      -- <源.blend> <assets-index.json>
"""
import bmesh
import bpy
import json
import sys

argv = sys.argv[sys.argv.index('--') + 1:]
if len(argv) < 2:
    raise SystemExit('需要参数：源.blend assets-index.json')
blend, index_path = argv[0], argv[1]

NAMES = ['一斗三升', '斗口单昂', '单翘单昂', '斗口重昂', '单翘重昂', '宋-四铺作']

with open(index_path, encoding='utf-8') as f:
    assets = json.load(f)['assets']

bpy.ops.wm.open_mainfile(filepath=blend)
bpy.ops.object.mode_set(mode='OBJECT')


def beam_components(mesh):
    """返回所有「进深跨度 > 1.0 m」的连通分量的 (ymin, ymax, zmin, zmax)。"""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    seen = set()
    out = []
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
            xs = [bm.verts[i].co.x for i in comp]
            out.append((min(xs), max(xs), min(ys), max(ys), min(zs), max(zs), len(comp)))
    bm.free()
    return out


print('// 由 scripts/blender/probe-dg-pbeam.py 生成，勿手改')
print('// 单位：米（@DK = 0.08），坐标已换成 three 局部系：')
print('//   three z = −Blender y（所以檐外端是 +z、室内端是 −z），three y = Blender z')
print('export const PILLAR_BEAM: readonly PillarBeamSpec[] = [')
for style, name in enumerate(NAMES):
    key = 'dg_pillar_' + name
    if key not in assets:
        print('  // %d %s: assets-index 缺失' % (style, name))
        continue
    obj = bpy.data.objects.get(assets[key]['obj'])
    if obj is None:
        print('  // %d %s: 找不到对象' % (style, name))
        continue
    comps = beam_components(obj.data)
    if not comps:
        print('  // %d %s: 无长分量' % (style, name))
        continue
    # 导出时按「跨度 > 1.0」整块搬进 pbeam-<style>.glb，所以这里取并集，
    # 与资产实际内容严格一致（style 0/1 的梁由两个分量拼成）。
    y0 = min(c[2] for c in comps)
    y1 = max(c[3] for c in comps)
    z0 = min(c[4] for c in comps)
    z1 = max(c[5] for c in comps)
    xh = max(max(abs(c[0]), abs(c[1])) for c in comps)
    nv = sum(c[6] for c in comps)
    print('  { zOut: %+.4f, zIn: %+.4f, yLow: %+.4f, yHigh: %+.4f, xHalf: %.4f }, // %d %s · %d 顶点 · %d 分量'
          % (-y0, -y1, z0, z1, xh, style, name, nv, len(comps)))
print(']')

print('PROBE_DONE')

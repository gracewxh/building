"""柱头科资产里「烘死的挑尖梁」的识别（探测 / 隔离渲染用，**导出不摘梁**）。

挑尖梁的梁头带卷杀 / 台阶、梁头里还有桁椀，它是柱头科几何的一部分：
摘掉梁头就没了，梁与桁也对不上（试过 `bisect_plane`，结论一样）。
导出时改为把 `dgPillarGN.Length` 钉在资产原始长度 1.6，运行时按每朵的
`tail` 推梁尾顶点（`src/scene/Stage.tsx: stretchTiaojian`）。

`BeamEnd` 顶点组只标注**梁尾那一圈**顶点（权重 1），所以：
  1. 取权重 > 0 的顶点作种子；
  2. 沿边 flood fill 出它们所在的连通分量；
  3. 整块删掉 —— 斗栱本体的连通分量一个顶点都不动。

实测（6 档）：一斗三升 364、斗口单昂 318、单翘单昂 378、斗口重昂 378、
单翘重昂 521 个顶点。四铺作（style 5）梁尾只有 12 个顶点（梁本身就是一根
12 顶点的方料），与梁身同一分量。

用法：`render-asset.py` 带 `DROP_BEAM=1` 时调用，只渲染斗栱本体，看清梁压住了哪些构件。
"""
import bpy
import bmesh


def _islands(bm):
    bm.verts.ensure_lookup_table()
    seen = set()
    out = []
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
        out.append(comp)
    return out


def beam_islands(obj):
    """返回 (连通分量列表, 顶点列表按分量分组)。"""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    comps = _islands(bm)
    bm.free()
    return comps


def _beam_seeds(me, obj):
    vg = obj.vertex_groups.get('BeamEnd')
    if vg is None:
        return set()
    seed = set()
    for v in me.vertices:
        for g in v.groups:
            if g.group == vg.index and g.weight > 0.0:
                seed.add(v.index)
    return seed


def _bbox(comps):
    out = []
    for c in comps:
        xs = [v.co.x for v in c]
        ys = [v.co.y for v in c]
        zs = [v.co.z for v in c]
        out.append((len(c), min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)))
    return out


def _apply(obj, drop_idx):
    import bmesh as _bm

    me = obj.data
    bm = _bm.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    _bm.ops.delete(bm, geom=[bm.verts[i] for i in drop_idx], context='VERTS')
    bm.to_mesh(me)
    bm.free()
    me.update()


def drop_baked_beam(obj, min_y=1.0, verbose=True):
    """摘掉柱头科 mesh 里烘死的挑尖梁，返回删除的顶点数。

    除「BeamEnd 所在分量」外，再兜一层：任何**到达 y ≥ min_y**（梁尾伸进室内
    的那端，正心线以里超过 1 m）的连通分量都算梁。斗栱本体最深的出跳不到
    0.8 m，所以这条判据不会误伤斗栱。
    """
    me = obj.data
    if me.users > 1:  # 防止误伤共享同一 datablock 的其它对象
        obj.data = me.copy()
        me = obj.data

    seed = _beam_seeds(me, obj)
    bm = bmesh.new()
    bm.from_mesh(me)
    comps = _islands(bm)
    drop = set()
    for comp in comps:
        idx = [v.index for v in comp]
        hit_seed = any(i in seed for i in idx)
        hit_tail = max(v.co.y for v in comp) >= min_y
        if hit_seed or hit_tail:
            drop.update(idx)
    # 统计必须在 bm.free() 之前做完（释放后 BMVert 全部失效）
    keep = [c for c in comps if not any(v.index in drop for v in c)]
    stat = (
        len(keep),
        max((max(v.co.z for v in c) for c in keep), default=0.0),
        min((min(v.co.y for v in c) for c in keep), default=0.0),
        max((max(v.co.y for v in c) for c in keep), default=0.0),
    )
    bm.free()
    if not drop:
        return 0
    if verbose:
        print('  梁分量删除 %d 顶点；剩余分量 %d 个，最高 z=%.3f，y 范围 [%.3f, %.3f]'
              % (len(drop), stat[0], stat[1], stat[2], stat[3]))
    _apply(obj, drop)

    gn = obj.modifiers.get('dgPillarGN')
    if gn is not None:
        obj.modifiers.remove(gn)
    for g in list(obj.vertex_groups):
        obj.vertex_groups.remove(g)
    return len(drop)

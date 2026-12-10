# -*- coding: utf-8 -*-
"""
ACA 几何测量器 —— 在 Blender 内运行，把"参数 -> 几何"的实测值导出 JSON + CSV。

【怎么跑】
  方式 1（推荐，先验通）：
      1. 打开一个已经用 ACA 插件生成了建筑的 .blend
      2. 切到 Scripting 工作区 -> 新建文本 -> 粘贴本文件全部内容 -> Run Script
      3. 结果写在 OUT_DIR 下（见下方常量，可改）

  方式 2（批量，命令行）：
      blender your.blend --background --python aca_dump.py -- --out "D:/桌面/blender古建筑/docs/data/probe"
      可选：-- --building "建筑名"   只测指定建筑
      可选：-- --fast               跳过超大网格的连通块分解（快，但拿不到檩位）

【测什么】见 docs/01-参数扫描矩阵.md 的 M1-M18。
【输出】
      <out>/samples/<ID>.json     单样本全量
      <out>/samples-summary.csv   一行一样本的标量表
"""

import bpy
import bmesh
import csv
import json
import os
import sys
import math
import traceback
from mathutils import Vector

# ----------------------------------------------------------------------------
# 配置
# ----------------------------------------------------------------------------
OUT_DIR = r"D:/桌面/blender古建筑/docs/data/probe"

# 单个网格做连通块(island)分解的顶点上限；超过则跳过（避免卡死）
MAX_ISLAND_VERTS = 150000
# 求点云 profile 时的采样点数上限
MAX_PROFILE_PTS = 200000

# 层根节点的 aca_type -> 层名
LAYER_TYPES = {
    "base_root": "platform",
    "floor": "floor",
    "wall_root": "wall",
    "dg_root": "dougong",
    "beam_root": "beam",
    "rafter_root": "rafter",
    "board_root": "board",
    "tile_root": "tiles",
    "balcony_root": "balcony",
    "asset_root": "asset",
}


# ----------------------------------------------------------------------------
# 基础工具
# ----------------------------------------------------------------------------
def aca_type(obj):
    try:
        return obj.ACA_data.aca_type or ""
    except Exception:
        return ""


def aca_data(obj):
    try:
        return obj.ACA_data
    except Exception:
        return None


def get_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    out = {"out": OUT_DIR, "building": "", "fast": False}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--out" and i + 1 < len(argv):
            out["out"] = argv[i + 1]; i += 2
        elif a == "--building" and i + 1 < len(argv):
            out["building"] = argv[i + 1]; i += 2
        elif a == "--fast":
            out["fast"] = True; i += 1
        else:
            i += 1
    return out


def dump_group(pg):
    """把一个 PropertyGroup 的标量属性全部导出。"""
    res = {}
    if pg is None:
        return res
    try:
        keys = list(pg.bl_rna.properties.keys())
    except Exception:
        return res
    for k in keys:
        if k == "rna_type":
            continue
        try:
            v = getattr(pg, k)
        except Exception:
            continue
        # 嵌套 group / collection 跳过（另有专门处理）
        try:
            if hasattr(v, "bl_rna"):
                continue
        except Exception:
            pass
        if isinstance(v, bool):
            res[k] = v
        elif isinstance(v, (int, float)):
            res[k] = round(v, 6) if isinstance(v, float) else v
        elif isinstance(v, str):
            res[k] = v
        else:
            # FloatVector / IntVector 等
            try:
                res[k] = [round(float(x), 6) for x in v]
            except Exception:
                pass
    return res


def layer_of(obj):
    """向上找层根节点，返回层名。"""
    cur = obj
    depth = 0
    while cur is not None and depth < 12:
        t = aca_type(cur)
        if t in LAYER_TYPES:
            return LAYER_TYPES[t]
        cur = cur.parent
        depth += 1
    return ""


def world_bbox(objs):
    """若干对象的并集世界包围盒 -> [minx,miny,minz,maxx,maxy,maxz]"""
    lo = [1e18, 1e18, 1e18]
    hi = [-1e18, -1e18, -1e18]
    found = False
    for o in objs:
        if o.type != "MESH" or not o.data or len(o.data.vertices) == 0:
            continue
        mw = o.matrix_world
        for c in o.bound_box:
            p = mw @ Vector((c[0], c[1], c[2]))
            lo[0] = min(lo[0], p.x); lo[1] = min(lo[1], p.y); lo[2] = min(lo[2], p.z)
            hi[0] = max(hi[0], p.x); hi[1] = max(hi[1], p.y); hi[2] = max(hi[2], p.z)
            found = True
    if not found:
        return None
    return [round(v, 5) for v in (lo + hi)]


def obj_local_bbox_size(obj):
    """对象自身（已应用尺寸）在世界空间下的近似包围尺寸"""
    if obj.type != "MESH":
        return None
    mw = obj.matrix_world
    lo = [1e18, 1e18, 1e18]; hi = [-1e18, -1e18, -1e18]
    for c in obj.bound_box:
        p = mw @ Vector((c[0], c[1], c[2]))
        lo[0] = min(lo[0], p.x); lo[1] = min(lo[1], p.y); lo[2] = min(lo[2], p.z)
        hi[0] = max(hi[0], p.x); hi[1] = max(hi[1], p.y); hi[2] = max(hi[2], p.z)
    return {
        "size": [round(hi[i] - lo[i], 5) for i in range(3)],
        "center": [round((hi[i] + lo[i]) / 2, 5) for i in range(3)],
        "min": [round(v, 5) for v in lo],
        "max": [round(v, 5) for v in hi],
    }


def mesh_islands(obj, tol=1e-4):
    """
    把已 join 的网格按连通块分解，返回每块的包围盒。
    这是读"檩位标高""梁位""脊件"的主力手段 —— join 之后只能这么量。
    """
    if obj.type != "MESH" or not obj.data:
        return None
    nv = len(obj.data.vertices)
    if nv == 0:
        return None
    if nv > MAX_ISLAND_VERTS:
        return {"skipped": True, "reason": "verts>%d" % MAX_ISLAND_VERTS, "verts": nv}

    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        bm.verts.ensure_lookup_table()
        mw = obj.matrix_world
        visited = set()
        out = []
        verts = list(bm.verts)
        for v in verts:
            if v.index in visited:
                continue
            stack = [v]
            visited.add(v.index)
            comp = []
            while stack:
                cur = stack.pop()
                comp.append(cur)
                for e in cur.link_edges:
                    o = e.other_vert(cur)
                    if o.index not in visited:
                        visited.add(o.index)
                        stack.append(o)
            if not comp:
                continue
            lo = [1e18, 1e18, 1e18]; hi = [-1e18, -1e18, -1e18]
            for c in comp:
                p = mw @ c.co
                lo[0] = min(lo[0], p.x); lo[1] = min(lo[1], p.y); lo[2] = min(lo[2], p.z)
                hi[0] = max(hi[0], p.x); hi[1] = max(hi[1], p.y); hi[2] = max(hi[2], p.z)
            out.append({
                "c": [round((lo[i] + hi[i]) / 2, 5) for i in range(3)],
                "s": [round(hi[i] - lo[i], 5) for i in range(3)],
                "min": [round(v_, 5) for v_ in lo],
                "max": [round(v_, 5) for v_ in hi],
                "n": len(comp),
            })
    except Exception as e:
        bm.free()
        return {"error": repr(e)}
    bm.free()

    out.sort(key=lambda d: (round(d["c"][2], 4), round(d["c"][0], 4), round(d["c"][1], 4)))
    return {"count": len(out), "items": out}


def mesh_profile(obj, axis="y", bins=48):
    """
    沿指定轴切段，统计每段的 z 最小/最大值。
    用途：瓦面坡面控制点、屋面举折曲线的实测。
    """
    return mesh_profile_multi([obj], axis, bins)


def mesh_profile_multi(objs, axis="y", bins=48):
    """多对象合并剖面。瓦作层可能由若干 mesh 组成（正身/两山/屋脊），需要合并后看坡面。"""
    pts = []
    total = 0
    per = max(1, MAX_PROFILE_PTS // max(1, len(objs)))
    for obj in objs:
        if obj.type != "MESH" or not obj.data:
            continue
        verts = obj.data.vertices
        nv = len(verts)
        total += nv
        if nv == 0:
            continue
        stride = max(1, nv // per)
        mw = obj.matrix_world
        for i in range(0, nv, stride):
            pts.append(mw @ verts[i].co)
    if not pts:
        return None
    if axis == "y":
        val = lambda p: p.y
    elif axis == "x":
        val = lambda p: p.x
    else:
        val = lambda p: p.x
    vs = [val(p) for p in pts]
    lo, hi = min(vs), max(vs)
    if hi - lo < 1e-9:
        return None
    width = (hi - lo) / bins
    buckets = [[None, None, 0] for _ in range(bins)]
    for p, v in zip(pts, vs):
        k = int((v - lo) / width)
        if k >= bins:
            k = bins - 1
        b = buckets[k]
        b[0] = p.z if b[0] is None else min(b[0], p.z)
        b[1] = p.z if b[1] is None else max(b[1], p.z)
        b[2] += 1
    out = []
    for k, b in enumerate(buckets):
        if b[2] == 0:
            continue
        out.append([round(lo + (k + 0.5) * width, 5), round(b[0], 5), round(b[1], 5), b[2]])
    return {"axis": axis, "bins": bins, "rows": out, "sampled": len(pts), "total_verts": total}


def collect_buildings():
    res = []
    for o in bpy.data.objects:
        if aca_type(o) == "building":
            res.append(o)
    return res


def all_descendants(root):
    out = []
    stack = list(root.children)
    while stack:
        c = stack.pop()
        out.append(c)
        stack.extend(c.children)
    return out


# ----------------------------------------------------------------------------
# 单建筑测量
# ----------------------------------------------------------------------------
def measure_building(building, sample_id, fast=False):
    bData = aca_data(building)
    kids = all_descendants(building)

    rec = {
        "id": sample_id,
        "building": building.name,
        "params": dump_group(bData),
        "object_count": len(kids),
        "layers": {},
        "objects": [],
        "bbox": world_bbox(kids),
    }

    # ---- 对象级清单 ----
    by_layer = {}
    for o in kids:
        lay = layer_of(o)
        by_layer.setdefault(lay, []).append(o)
        entry = {
            "name": o.name,
            "type": o.type,
            "aca_type": aca_type(o),
            "layer": lay,
            "loc": [round(v, 5) for v in o.matrix_world.translation],
            "rot": [round(math.degrees(v), 3) for v in o.matrix_world.to_euler()],
            "scale": [round(v, 5) for v in o.matrix_world.to_scale()],
        }
        if o.type == "MESH" and o.data:
            entry["verts"] = len(o.data.vertices)
            entry["polys"] = len(o.data.polygons)
            bb = obj_local_bbox_size(o)
            if bb:
                entry["bbox_size"] = bb["size"]
                entry["bbox_min"] = bb["min"]
                entry["bbox_max"] = bb["max"]
            entry["mats"] = [m.name if m else "" for m in o.data.materials]
        rec["objects"].append(entry)

    # ---- 柱位 / 柱尺寸 ----
    pillars = [o for o in kids if aca_type(o) == "pillar"]
    rec["layers"]["pillars"] = {
        "count": len(pillars),
        "positions": [[round(o.matrix_world.translation.x, 5),
                       round(o.matrix_world.translation.y, 5)] for o in pillars],
        "names": [o.name for o in pillars],
    }
    if pillars:
        sizes = []
        for o in pillars:
            if o.type == "MESH":
                bb = obj_local_bbox_size(o)
                if bb:
                    sizes.append(bb["size"])
        if sizes:
            rec["layers"]["pillars"]["size_x_avg"] = round(sum(s[0] for s in sizes) / len(sizes), 5)
            rec["layers"]["pillars"]["size_y_avg"] = round(sum(s[1] for s in sizes) / len(sizes), 5)
            rec["layers"]["pillars"]["size_z_avg"] = round(sum(s[2] for s in sizes) / len(sizes), 5)

    # ---- 斗栱 ----
    dg = by_layer.get("dougong", [])
    dg_items = []
    for o in dg:
        e = {"name": o.name, "aca_type": aca_type(o),
             "loc": [round(v, 5) for v in o.matrix_world.translation]}
        if o.type == "MESH":
            bb = obj_local_bbox_size(o)
            if bb:
                e["size"] = bb["size"]
        dg_items.append(e)
    pingban = [o for o in dg if "平板枋" in o.name]
    rec["layers"]["dougong"] = {
        "count": len(dg),
        "by_name": {},
        "items": dg_items,
        "pingbanfang": [{"name": o.name,
                         "size": (obj_local_bbox_size(o) or {}).get("size"),
                         "loc": [round(v, 5) for v in o.matrix_world.translation]}
                        for o in pingban],
    }
    for o in dg:
        k = o.name.split(".")[0]
        rec["layers"]["dougong"]["by_name"][k] = rec["layers"]["dougong"]["by_name"].get(k, 0) + 1

    # 按"面"分组求攒距：同一条边上的斗栱（y 近似相等或 x 近似相等）
    xs = sorted({round(o.matrix_world.translation.x, 4) for o in dg if o.type == "MESH"})
    ys = sorted({round(o.matrix_world.translation.y, 4) for o in dg if o.type == "MESH"})
    rec["layers"]["dougong"]["unique_x"] = xs
    rec["layers"]["dougong"]["unique_y"] = ys

    # ---- 台基 ----
    plat = [o for o in by_layer.get("platform", [])]
    rec["layers"]["platform"] = {
        "objects": [o.name for o in plat],
        "bbox": world_bbox(plat),
    }
    if plat:
        bb = world_bbox(plat)
        if bb:
            rec["layers"]["platform"]["height"] = round(bb[5] - bb[2], 5)
            xtot = rec["params"].get("x_total")
            if xtot:
                rec["layers"]["platform"]["extend_est"] = round((bb[3] - bb[0] - xtot) / 2, 5)

    # ---- 梁架（檩位）----
    beam_objs = by_layer.get("beam", [])
    rec["layers"]["beam"] = {"objects": [o.name for o in beam_objs], "bbox": world_bbox(beam_objs)}
    purlin = [o for o in beam_objs if "桁架" in o.name]
    if purlin and not fast:
        islands = mesh_islands(purlin[0])
        rec["layers"]["beam"]["purlin_islands"] = islands
        if islands and islands.get("items"):
            rec["layers"]["beam"]["purlin_z"] = [it["c"][2] for it in islands["items"]]
    beam_real = [o for o in beam_objs if "梁架" in o.name]
    if beam_real and not fast:
        rec["layers"]["beam"]["beam_islands"] = mesh_islands(beam_real[0])

    # ---- 椽架 / 望板 ----
    raf_objs = by_layer.get("rafter", [])
    rec["layers"]["rafter"] = {"objects": [o.name for o in raf_objs], "bbox": world_bbox(raf_objs)}
    for key, name_key in (("main", "正身椽架"), ("corner", "翼角椽架")):
        tgt = [o for o in raf_objs if name_key in o.name]
        if tgt:
            rec["layers"]["rafter"][key] = {
                "bbox": world_bbox(tgt),
                "islands": (None if fast else mesh_islands(tgt[0])),
            }
    board = by_layer.get("board", [])
    rec["layers"]["board"] = {"objects": [o.name for o in board], "bbox": world_bbox(board)}

    # ---- 瓦作 ----
    tile_objs = by_layer.get("tiles", [])
    rec["layers"]["tiles"] = {"objects": [o.name for o in tile_objs], "bbox": world_bbox(tile_objs)}
    # 瓦作层可能混入布尔裁剪盒(tile.bool)与辅助曲线(前后正身坡线)。只留真正的瓦面 mesh。
    tile_meshes = [o for o in tile_objs if o.type == "MESH" and "瓦作" in o.name]
    if not tile_meshes:
        bad = ("bool", "坡线", "curve", "裁剪", "瓦口线", "瓦垄线")
        tile_meshes = [o for o in tile_objs
                       if o.type == "MESH" and not any(b in o.name.lower() for b in bad)]
    if tile_meshes:
        rec["layers"]["tiles"]["profile_y"] = mesh_profile_multi(tile_meshes, "y", 48)
        rec["layers"]["tiles"]["profile_x"] = mesh_profile_multi(tile_meshes, "x", 24)
        rec["layers"]["tiles"]["mesh_names"] = [o.name for o in tile_meshes]
        if not fast and len(tile_meshes) == 1:
            rec["layers"]["tiles"]["islands"] = mesh_islands(tile_meshes[0])

    # ---- 起翘参考点（插件自己回写的，最省事的校验量）----
    qp = rec["params"].get("roof_qiao_point")
    rec["derived"] = {
        "x_total": rec["params"].get("x_total"),
        "y_total": rec["params"].get("y_total"),
        "dg_total": rec["layers"]["dougong"]["count"],
        "qiao_point": qp,
        "platform_h": rec["layers"].get("platform", {}).get("height"),
    }
    return rec


# ----------------------------------------------------------------------------
# 主流程
# ----------------------------------------------------------------------------
def main():
    args = get_args()
    out_dir = args["out"]
    os.makedirs(os.path.join(out_dir, "samples"), exist_ok=True)

    buildings = collect_buildings()
    if args["building"]:
        buildings = [b for b in buildings if b.name == args["building"]]

    if not buildings:
        print("[aca_dump] 没找到 ACA 建筑（对象需带 ACA_data.aca_type == 'building'）")
        print("          先确认：这个 .blend 里的建筑是用 ACA 插件生成的，且未被 Join 成整体。")
        return

    print("[aca_dump] 找到 %d 个建筑" % len(buildings))

    rows = []
    for idx, b in enumerate(buildings):
        sid = args.get("_sid") or ("%s" % b.name).replace("/", "_")
        print("[aca_dump] 测量 %s ..." % b.name)
        try:
            rec = measure_building(b, sid, fast=args["fast"])
        except Exception:
            traceback.print_exc()
            continue

        p = os.path.join(out_dir, "samples", "%s.json" % sid)
        with open(p, "w", encoding="utf-8") as f:
            json.dump(rec, f, ensure_ascii=False, indent=1)
        print("           -> %s" % p)

        rows.append(summarize(rec))

    if rows:
        p = os.path.join(out_dir, "samples-summary.csv")
        cols = list(rows[0].keys())
        with open(p, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols)
            w.writeheader()
            for r in rows:
                w.writerow(r)
        print("[aca_dump] 汇总 -> %s" % p)

    print("[aca_dump] 完成")


def summarize(rec):
    p = rec["params"]
    L = rec["layers"]
    purlin_z = L.get("beam", {}).get("purlin_z") or []
    tiles = L.get("tiles", {})
    prof = tiles.get("profile_y", {})
    eave_z = ""
    ridge_z = ""
    if prof and prof.get("rows"):
        eave_z = min(r[1] for r in prof["rows"])
        ridge_z = max(r[2] for r in prof["rows"])
    corner = L.get("rafter", {}).get("corner", {}) or {}
    cb = corner.get("bbox")
    main = L.get("rafter", {}).get("main", {}) or {}
    mb = main.get("bbox")
    corner_rise = round(cb[5] - mb[5], 5) if (cb and mb) else ""
    plat = L.get("platform", {})
    bb = rec.get("bbox") or []
    return {
        "id": rec["id"],
        "building": rec["building"],
        "DK": p.get("DK"),
        "roof_style": p.get("roof_style"),
        "dg_style": p.get("dg_style"),
        "dg_style_used": p.get("dg_style"),
        "use_dg": p.get("use_dg"),
        "rafter_count": p.get("rafter_count"),
        "juzhe": p.get("juzhe"),
        "tuishan": p.get("tuishan"),
        "shoushan": p.get("shoushan"),
        "qiqiao": p.get("qiqiao"),
        "chong": p.get("chong"),
        "shengqi": p.get("shengqi"),
        "x_rooms": p.get("x_rooms"),
        "y_rooms": p.get("y_rooms"),
        "x_total": p.get("x_total"),
        "y_total": p.get("y_total"),
        "pillar_h_in": p.get("pillar_height"),
        "pillar_d_in": p.get("pillar_diameter"),
        "pillar_h_meas": L.get("pillars", {}).get("size_z_avg", ""),
        "pillar_d_meas": L.get("pillars", {}).get("size_x_avg", ""),
        "pillar_n": L.get("pillars", {}).get("count", ""),
        "platform_h_in": p.get("platform_height"),
        "platform_h_meas": plat.get("height", ""),
        "platform_ext_in": p.get("platform_extend"),
        "platform_ext_meas": plat.get("extend_est", ""),
        "dg_h_in": p.get("dg_height"),
        "dg_ext_in": p.get("dg_extend"),
        "dg_gap_in": p.get("dg_gap"),
        "dg_n": L.get("dougong", {}).get("count", ""),
        "purlin_n": len(purlin_z),
        "purlin_z_list": "|".join("%.4f" % z for z in purlin_z),
        "eave_z": eave_z,
        "ridge_z": ridge_z,
        "corner_rise": corner_rise,
        "qiao_point": rec["derived"].get("qiao_point"),
        "obj_count": rec["object_count"],
        "bbox_x": round(bb[3] - bb[0], 4) if bb else "",
        "bbox_y": round(bb[4] - bb[1], 4) if bb else "",
        "bbox_z": round(bb[5] - bb[2], 4) if bb else "",
    }


if __name__ == "__main__":
    main()

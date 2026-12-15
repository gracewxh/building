# -*- coding: utf-8 -*-
"""
aca_assets.py — 资产库取证器

用途：打开 acaAssets.blend，按 template/assetsIndex.xml 的资产名映射，把每个资产
      对象的真实尺寸、自定义属性、连通块（islands）分解全部导出为 JSON。

为什么需要它：
  buildRooftile.__getTileDimData 里所有瓦件尺寸都来自 `资产.dimensions * tileScale`，
  一个公式都没有；斗栱的 dgHeight / dgExtend 也来自对象自定义属性。
  这些数只能从 .blend 里读，读不出来就无法复刻。

用法：
  blender --background "D:/桌面/ACA建筑古韵/acaAssets.blend" \
          --python aca_assets.py -- --out "D:/桌面/blender古建筑/docs/data/assets" \
          --mode all

  --mode index    只出对象级信息（快，约 20 秒）
  --mode islands  额外做连通块分解（慢，斗栱/瓦件要几十秒）
  --only a,b,c    只处理名字含这些关键字的对象
"""

import bpy
import bmesh
import json
import os
import sys
import time
from mathutils import Vector

# ---------------------------------------------------------------- 参数

def get_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    a = {"out": r"D:/桌面/blender古建筑/docs/data/assets",
         "mode": "all",
         "only": None,
         "island_limit": 400}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        elif k == "--mode" and i + 1 < len(argv):
            a["mode"] = argv[i + 1]; i += 2
        elif k == "--only" and i + 1 < len(argv):
            a["only"] = [s.strip() for s in argv[i + 1].split(",") if s.strip()]; i += 2
        elif k == "--island-limit" and i + 1 < len(argv):
            a["island_limit"] = int(argv[i + 1]); i += 2
        else:
            i += 1
    return a


# ---------------------------------------------------------------- 资产清单
# 与 template/assetsIndex.xml 一一对应；List 型资产展开为 6 个 style
# 只列复刻必需的，材质名不列

ASSET_MAP = {
    # 柱 / 柱础 / 梁枋
    "pillar":            {"obj": "Pillar.Paint",       "note": "檐柱"},
    "pillar_lift":       {"obj": "Hanging-Pillar",     "note": "垂柱/悬柱"},
    "pillarbase":        {"obj": "PlainColumnBase",    "note": "柱顶石"},
    "cornerbeam":        {"obj": "CornerRafter",       "note": "角梁(子角梁)"},
    "bofeng":            {"obj": "BargeBoard",         "note": "博风板"},
    "bawangquan":        {"obj": "Paint.Bawangquan",   "note": "霸王拳"},
    "queti":             {"obj": "Queti.auto",         "note": "雀替"},
    "ccfang":            {"obj": "Cross-Tie-Beam",     "note": "穿插枋"},
    "walleave":          {"obj": "WallEave",           "note": "墙檐"},
    # 瓦件
    "flatTile":          {"obj": "Flat-Tile",          "note": "板瓦"},
    "circularTile":      {"obj": "Circular-Tile",      "note": "筒瓦"},
    "eaveTile":          {"obj": "Eave-Tile",          "note": "勾头/瓦当"},
    "dripTile":          {"obj": "Drip-Tile",          "note": "滴水"},
    "ridgeTop":          {"obj": "Ridge-Top",          "note": "脊筒/脊身"},
    "ridgeBack":         {"obj": "Ridge-Back",         "note": "脊背(后)"},
    "ridgeFront":        {"obj": "Ridge-Front",        "note": "脊前(正面)"},
    "ridgeEnd":          {"obj": "Ridge-End",          "note": "脊端"},
    "chiwen":            {"obj": "Chiwen",             "note": "正吻"},
    "hejiaowen":         {"obj": "CornerChiwen",       "note": "合角吻"},
    "baoding":           {"obj": "PagodaTop",          "note": "宝顶"},
    "chuishou":          {"obj": "VerticalRidgeBeast", "note": "垂兽"},
    "taoshou":           {"obj": "CornerDrainBeast",   "note": "套兽"},
    # 门 / 栏杆
    "door_pushou":       {"obj": "DoorKnocker",        "note": "铺首"},
    "door_ding":         {"obj": "DoorNail",           "note": "门钉"},
    "door_zan":          {"obj": "DoorPin",            "note": "门簪"},
    "railing_pillar":    {"obj": "RailingPillar",      "note": "望柱"},
    "railing_vase":      {"obj": "RailingVase",        "note": "栏板/宝瓶"},
    "xuanyu":            {"obj": "PendentFish",        "note": "悬鱼"},
    # 屋脊走兽（11 个）
    "paoshou_0":  {"obj": "0-Immortal",     "note": "仙人"},
    "paoshou_1":  {"obj": "1-Dragon",       "note": "龙"},
    "paoshou_2":  {"obj": "2-Phoenix",      "note": "凤"},
    "paoshou_3":  {"obj": "3-Lion",         "note": "狮"},
    "paoshou_4":  {"obj": "4-SeaHorse",     "note": "海马"},
    "paoshou_5":  {"obj": "5-HeavenlyHorse", "note": "天马"},
    "paoshou_6":  {"obj": "6-xiayu",        "note": "狎鱼"},
    "paoshou_7":  {"obj": "7-Suanni",       "note": "狻猊"},
    "paoshou_8":  {"obj": "8-Xiezhi",       "note": "獬豸"},
    "paoshou_9":  {"obj": "9-Douniu",       "note": "斗牛"},
    "paoshou_10": {"obj": "10-Hangshi",     "note": "行什"},
    # 斗栱几何辅助（GeometryNodes 用）
    "tilegrid":   {"obj": "TileGrid",       "note": "瓦垄网格生成器"},
    "cur_eave":   {"obj": "檐口瓦垄线",     "note": "檐口线"},
    "cur_body":   {"obj": "正身瓦垄线",     "note": "正身坡线"},
    "cur_side":   {"obj": "翼角瓦垄线",     "note": "侧边瓦垄线"},
}

DG_STYLES = ["一斗三升", "斗口单昂", "单翘单昂", "斗口重昂", "单翘重昂", "宋-四铺作"]

DG_MAP = {}
for _s in DG_STYLES:
    DG_MAP["dg_pillar_%s" % _s] = {"obj": "%s.柱头科" % _s, "note": "柱头科"}
    DG_MAP["dg_fillgap_%s" % _s] = {"obj": "%s.平身科" % _s, "note": "平身科"}
    DG_MAP["dg_corner_%s" % _s] = {"obj": "%s.角科" % _s, "note": "角科"}
    DG_MAP["dg_balcony_pillar_%s" % _s] = {"obj": "%s.平坐" % _s, "note": "平坐斗栱(角/柱)"}
    DG_MAP["dg_balcony_fillgap_%s" % _s] = {"obj": "%s.平身科.平坐" % _s, "note": "平坐平身科"}
    DG_MAP["dg_balcony_corner_%s" % _s] = {"obj": "%s.角科.平坐" % _s, "note": "平坐转角斗栱"}

# 宋式对象名与清式不同，补别名
DG_ALIAS = {
    "dg_pillar_宋-四铺作":  "四铺作插昂.柱头",
    "dg_fillgap_宋-四铺作": "四铺作插昂.补间",
    "dg_corner_宋-四铺作":  "四铺作插昂.转角",
    "dg_balcony_pillar_宋-四铺作": "四铺作插昂.平坐",
    "dg_balcony_fillgap_宋-四铺作": "四铺作插昂.补间.平坐",
    "dg_balcony_corner_宋-四铺作": "四铺作插昂.转角.平坐",
}


# ---------------------------------------------------------------- 几何工具

def world_bbox(objs):
    if not objs:
        return None
    mn = [1e18] * 3
    mx = [-1e18] * 3
    for o in objs:
        if o.type != "MESH" or not o.data:
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            p = mw @ v.co
            for i in range(3):
                if p[i] < mn[i]:
                    mn[i] = p[i]
                if p[i] > mx[i]:
                    mx[i] = p[i]
    if mn[0] > 1e17:
        return None
    return {"min": [round(x, 5) for x in mn],
            "max": [round(x, 5) for x in mx],
            "size": [round(mx[i] - mn[i], 5) for i in range(3)],
            "center": [round((mx[i] + mn[i]) / 2, 5) for i in range(3)]}


def custom_props(o):
    out = {}
    for k in o.keys():
        if k == "_RNA_UI":
            continue
        try:
            v = o[k]
            if hasattr(v, "to_list"):
                v = list(v)
            elif hasattr(v, "__len__") and not isinstance(v, str):
                v = list(v)
            if isinstance(v, (int, float, str, bool, list)):
                out[k] = v
        except Exception:
            pass
    return out


def mesh_islands(o, limit=400, max_verts=400000):
    """
    连通块分解：每个 island = 一个独立零件（斗、升、昂、翘…）。
    返回每个零件的世界坐标 bbox。
    """
    if o.type != "MESH" or not o.data:
        return None
    nv = len(o.data.vertices)
    if nv == 0 or nv > max_verts:
        return {"skipped": True, "reason": "verts=%d" % nv}
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    visited = set()
    comps = []
    for v in bm.verts:
        if v.index in visited:
            continue
        stack = [v]
        visited.add(v.index)
        comp = []
        while stack:
            cur = stack.pop()
            comp.append(cur.index)
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if ov.index not in visited:
                    visited.add(ov.index)
                    stack.append(ov)
        comps.append(comp)
        if len(comps) > limit:
            break
    bm.free()

    mw = o.matrix_world
    verts = o.data.vertices
    out = []
    for comp in comps:
        mn = [1e18] * 3
        mx = [-1e18] * 3
        for vi in comp:
            p = mw @ verts[vi].co
            for i in range(3):
                if p[i] < mn[i]:
                    mn[i] = p[i]
                if p[i] > mx[i]:
                    mx[i] = p[i]
        out.append({
            "n": len(comp),
            "c": [round((mx[i] + mn[i]) / 2, 5) for i in range(3)],
            "s": [round(mx[i] - mn[i], 5) for i in range(3)],
        })
    out.sort(key=lambda t: (-t["s"][2], t["c"][0], t["c"][1]))
    return {"islands": out, "count": len(out), "total_verts": nv}


def desc_obj(o):
    d = {
        "name": o.name,
        "type": o.type,
        "parent": o.parent.name if o.parent else None,
        "location": [round(x, 5) for x in o.location],
        "rotation_euler": [round(x, 5) for x in o.rotation_euler],
        "scale": [round(x, 5) for x in o.scale],
        "dimensions": [round(x, 5) for x in o.dimensions],
        "props": custom_props(o),
    }
    if o.type == "MESH" and o.data:
        d["verts"] = len(o.data.vertices)
        d["polys"] = len(o.data.polygons)
        d["materials"] = [m.name for m in o.data.materials if m]
        d["bbox"] = world_bbox([o])
    if o.type in ("CURVE", "FONT"):
        d["bbox"] = None
    return d


# ---------------------------------------------------------------- 主流程

def main():
    args = get_args()
    os.makedirs(args["out"], exist_ok=True)
    t0 = time.time()

    print("[assets] 文件 =", bpy.data.filepath)
    print("[assets] 对象总数 =", len(bpy.data.objects))
    print("[assets] mesh 数 =", len(bpy.data.meshes))

    # 建索引：名字 → 对象（含同名后缀）
    by_name = {}
    for o in bpy.data.objects:
        by_name.setdefault(o.name, []).append(o)

    def find(name):
        hits = by_name.get(name)
        if hits:
            return hits
        # 允许 "xxx.001" 之类
        pref = name + "."
        out = []
        for o in bpy.data.objects:
            if o.name == name or (o.name.startswith(pref) and o.name[len(pref):].isdigit()):
                out.append(o)
        return out

    full = dict(ASSET_MAP)
    full.update(DG_MAP)
    for k, alt in DG_ALIAS.items():
        if k in full:
            full[k] = {"obj": alt, "note": full[k]["note"] + "(宋式对象名)"}

    if args["only"]:
        full = {k: v for k, v in full.items()
                if any(s in k or s in v["obj"] for s in args["only"])}

    result = {
        "source_file": bpy.data.filepath,
        "object_count": len(bpy.data.objects),
        "assets": {},
    }

    missing = []
    for key in sorted(full):
        spec = full[key]
        objs = find(spec["obj"])
        if not objs:
            missing.append({"key": key, "obj": spec["obj"], "note": spec["note"]})
            continue

        entry = {"key": key, "obj": spec["obj"], "note": spec["note"],
                 "found": [o.name for o in objs]}

        # 对象自身 + 所有子对象一起算总 bbox
        all_objs = list(objs)
        for o in objs:
            try:
                all_objs.extend(list(o.children_recursive))
            except Exception:
                pass
        entry["bbox_total"] = world_bbox(all_objs)
        entry["items"] = [desc_obj(o) for o in objs]

        if args["mode"] in ("all", "islands"):
            isl = {}
            for o in objs:
                r = mesh_islands(o, limit=args["island_limit"])
                if r:
                    isl[o.name] = r
            entry["islands"] = isl

        result["assets"][key] = entry
        sz = entry["bbox_total"]["size"] if entry["bbox_total"] else None
        print("[assets] %-32s %-28s %s" % (key, spec["obj"], sz))

    result["missing"] = missing
    out_path = os.path.join(args["out"], "assets-%s.json" % args["mode"])
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)

    print("[assets] 缺失 %d 项: %s" % (len(missing), [m["obj"] for m in missing]))
    print("[assets] 写出 %s（%.1f KB, %.1f s）" % (
        out_path, os.path.getsize(out_path) / 1024, time.time() - t0))

    # 附带：全部对象名清单，便于后续查漏
    names_path = os.path.join(args["out"], "all-object-names.txt")
    with open(names_path, "w", encoding="utf-8") as f:
        for o in sorted(bpy.data.objects, key=lambda x: x.name):
            f.write("%s\t%s\n" % (o.name, o.type))
    print("[assets] 对象名清单 → %s" % names_path)


if __name__ == "__main__":
    main()

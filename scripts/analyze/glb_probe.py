# -*- coding: utf-8 -*-
"""
glb_probe.py — 二进制 glTF 结构探针（纯标准库，无需 three.js / Blender）

用途：
  1. 打印 scene graph（node 树 + 每个 node 的 TRS 矩阵）
  2. 每个 mesh.primitive 的 POSITION accessor 的 min/max → 本地包围盒
  3. 乘上位姿矩阵 → 世界包围盒
  4. 按节点统计零件，便于判断「斗栱是不是一个整体 mesh」

用法：
  python scripts/analyze/glb_probe.py "D:/桌面/ACA建筑古韵/补间斗栱.glb"
  python scripts/analyze/glb_probe.py "xxx.glb" --json out.json
"""

import json
import struct
import sys
import os


# ---------------------------------------------------------------- 读容器

def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, ver, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF", "不是 glb: magic=%r" % magic
    off = 12
    js = None
    bin_chunk = None
    while off < length:
        clen, ctype = struct.unpack_from("<II", data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:      # JSON
            js = json.loads(chunk.decode("utf-8"))
        elif ctype == 0x004E4942:    # BIN
            bin_chunk = chunk
        off += 8 + clen
    return js, bin_chunk, len(data)


# ---------------------------------------------------------------- 矩阵

def mat_identity():
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def mat_mul(a, b):
    """列主序 4x4：result = a * b"""
    r = [0.0] * 16
    for c in range(4):
        for row in range(4):
            s = 0.0
            for k in range(4):
                s += a[k * 4 + row] * b[c * 4 + k]
            r[c * 4 + row] = s
    return r


def trs_to_mat(node):
    if "matrix" in node:
        return list(node["matrix"])
    t = node.get("translation", [0, 0, 0])
    r = node.get("rotation", [0, 0, 0, 1])       # x,y,z,w
    s = node.get("scale", [1, 1, 1])
    x, y, z, w = r
    # 四元数 → 旋转矩阵（列主序）
    m = [
        1 - 2 * (y * y + z * z), 2 * (x * y + z * w),     2 * (x * z - y * w),     0,
        2 * (x * y - z * w),     1 - 2 * (x * x + z * z), 2 * (y * z + x * w),     0,
        2 * (x * z + y * w),     2 * (y * z - x * w),     1 - 2 * (x * x + y * y), 0,
        0, 0, 0, 1,
    ]
    # 施加缩放
    for c in range(3):
        for row in range(3):
            m[c * 4 + row] *= s[c]
    # 施加平移
    m[12], m[13], m[14] = t
    return m


def apply(m, p):
    x, y, z = p
    return [
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    ]


def apply_dir(m, p):
    x, y, z = p
    return [
        m[0] * x + m[4] * y + m[8] * z,
        m[1] * x + m[5] * y + m[9] * z,
        m[2] * x + m[6] * y + m[10] * z,
    ]


def bbox_world(m, bmin, bmax):
    """把本地 bbox 的 8 个角变换到世界，取轴对齐包围盒"""
    corners = []
    for i in (0, 1):
        for j in (0, 1):
            for k in (0, 1):
                corners.append(apply(m, [bmin[0] if i else bmax[0],
                                         bmin[1] if j else bmax[1],
                                         bmin[2] if k else bmax[2]]))
    mn = [min(c[a] for c in corners) for a in range(3)]
    mx = [max(c[a] for c in corners) for a in range(3)]
    return mn, mx


# ---------------------------------------------------------------- 遍历

def walk(js, node_idx, parent_mat, depth, out, path):
    node = js["nodes"][node_idx]
    m = mat_mul(parent_mat, trs_to_mat(node))
    name = node.get("name", "#%d" % node_idx)
    rec = {
        "idx": node_idx,
        "name": name,
        "path": path + "/" + name,
        "depth": depth,
        "trs": {k: node[k] for k in ("translation", "rotation", "scale", "matrix") if k in node},
        "children": len(node.get("children", [])),
    }
    if "mesh" in node:
        mesh = js["meshes"][node["mesh"]]
        prims = mesh.get("primitives", [])
        rec["mesh"] = mesh.get("name", "#%d" % node["mesh"])
        rec["prims"] = len(prims)
        rec["materials"] = []
        gmin = [1e18] * 3
        gmax = [-1e18] * 3
        tri = 0
        vert = 0
        for p in prims:
            acc_i = p.get("indices")
            if acc_i is not None:
                tri += js["accessors"][acc_i]["count"] // 3
            pos = p["attributes"].get("POSITION")
            if pos is None:
                continue
            a = js["accessors"][pos]
            vert += a["count"]
            if "min" not in a or "max" not in a:
                continue
            mn, mx = bbox_world(m, a["min"], a["max"])
            for i in range(3):
                gmin[i] = min(gmin[i], mn[i])
                gmax[i] = max(gmax[i], mx[i])
            if "material" in p:
                rec["materials"].append(js["materials"][p["material"]].get("name", "?"))
        if gmin[0] < 1e17:
            rec["bbox_world"] = {
                "min": [round(x, 5) for x in gmin],
                "max": [round(x, 5) for x in gmax],
                "size": [round(gmax[i] - gmin[i], 5) for i in range(3)],
            }
        rec["tris"] = tri
        rec["verts"] = vert
        rec["materials"] = sorted(set(rec["materials"]))
    out.append(rec)
    for c in node.get("children", []):
        walk(js, c, m, depth + 1, out, path + "/" + name)


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    path = sys.argv[1]
    js, binc, total = read_glb(path)

    print("=" * 78)
    print("文件: %s  (%.2f MB)" % (os.path.basename(path), total / 1048576))
    print("生成器:", js.get("asset", {}).get("generator"))
    print("nodes=%d meshes=%d materials=%d images=%d" % (
        len(js.get("nodes", [])), len(js.get("meshes", [])),
        len(js.get("materials", [])), len(js.get("images", []))))

    scene = js.get("scene", 0)
    roots = js["scenes"][scene].get("nodes", [])
    print("根节点数:", len(roots))

    out = []
    for r in roots:
        walk(js, r, mat_identity(), 0, out, "")

    print("-" * 78)
    print("%-42s %-6s %-6s %-24s %s" % ("节点", "tris", "verts", "世界包围盒 size", "材质数"))
    for rec in out:
        if "mesh" not in rec:
            print("%-42s %-6s %-6s %-24s %s" % (
                ("  " * rec["depth"] + rec["name"])[:42], "(空)", "", "", ""))
            continue
        s = rec.get("bbox_world", {}).get("size")
        print("%-42s %-6d %-6d %-24s %d" % (
            ("  " * rec["depth"] + rec["name"])[:42], rec["tris"], rec["verts"],
            ("%.4f × %.4f × %.4f" % tuple(s)) if s else "?", len(rec["materials"])))

    # 总包围盒
    mn = [1e18] * 3
    mx = [-1e18] * 3
    for rec in out:
        b = rec.get("bbox_world")
        if not b:
            continue
        for i in range(3):
            mn[i] = min(mn[i], b["min"][i])
            mx[i] = max(mx[i], b["max"][i])
    print("-" * 78)
    print("整体包围盒 min=(%.4f, %.4f, %.4f) max=(%.4f, %.4f, %.4f)" % tuple(mn + mx))
    print("           size=(%.4f, %.4f, %.4f)" % tuple(mx[i] - mn[i] for i in range(3)))

    if "--json" in sys.argv:
        p = sys.argv[sys.argv.index("--json") + 1]
        with open(p, "w", encoding="utf-8") as f:
            json.dump({"file": path, "nodes": out,
                       "total_bbox": {"min": mn, "max": mx,
                                      "size": [mx[i] - mn[i] for i in range(3)]}},
                      f, ensure_ascii=False, indent=1)
        print("JSON →", p)


if __name__ == "__main__":
    main()

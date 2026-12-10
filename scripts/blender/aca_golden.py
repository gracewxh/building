# -*- coding: utf-8 -*-
"""
aca_golden.py — 黄金基准数据集生成器

作用：
  遍历插件自带的全部建筑模板，对每一个：
    1) 建出建筑
    2) 拦截 acaEngine 每个 get*Data 函数的「入参 + 返回值」
    3) 连同 bData 全字段一起存成一份 JSON

  这些 JSON 就是复刻工程的「黄金基准」（golden dataset）。
  TS 端每实现一个函数，就拿同样的 bData 跑一遍，逐字段和黄金值比对，
  误差 < 1e-6 即算通过。这比「看几何像不像」精确得多，也能定位到具体字段。

用法：
  # 全部根级模板
  blender --background --python aca_golden.py -- --out "D:/桌面/blender古建筑/docs/data/golden"

  # 指定若干
  blender --background --python aca_golden.py -- --only "三间悬山,五间歇山,三间庑殿"

  # 只抓部分函数（体积小、跑得快）
  blender --background --python aca_golden.py -- --fn getGridData,getRidgeData
"""

import bpy
import sys
import os
import json
import time
import traceback

# 复用 hook 的序列化与拦截实现
_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

import aca_hook as H   # noqa: E402

GOLDEN_BDATA_KEYS = None   # None = 全字段


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"out": r"D:/桌面/blender古建筑/docs/data/golden",
         "only": None, "fn": None, "depth": 14, "limit": 0, "maxrec": 0}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        elif k == "--only" and i + 1 < len(argv):
            a["only"] = [s.strip() for s in argv[i + 1].split(",") if s.strip()]; i += 2
        elif k == "--fn" and i + 1 < len(argv):
            a["fn"] = [s.strip() for s in argv[i + 1].split(",") if s.strip()]; i += 2
        elif k == "--depth" and i + 1 < len(argv):
            a["depth"] = int(argv[i + 1]); i += 2
        elif k == "--limit" and i + 1 < len(argv):
            a["limit"] = int(argv[i + 1]); i += 2
        elif k == "--maxrec" and i + 1 < len(argv):
            a["maxrec"] = int(argv[i + 1]); i += 2
        else:
            i += 1
    return a


def root_templates():
    """只取 template.xml 的根级 <template>（add_newbuilding 只认这些）"""
    import xml.etree.ElementTree as ET
    p = os.path.join(bpy.utils.resource_path('USER'),
                     "scripts/addons/ACA Builder/template/template.xml")
    root = ET.parse(p).getroot()
    names = []
    for t in root.findall("template"):
        n = t.find("template_name")
        if n is not None and n.text:
            names.append(n.text)
    return names


def bdata_snapshot(b):
    """把 bData 全字段导出（跳过内部字段）"""
    out = {}
    bd = b.ACA_data
    try:
        keys = list(bd.keys())
    except Exception:
        return out
    skip = {"aca_id", "splice_id", "aca_obj", "combo_children",
            "combo_location", "combo_rotation"}
    for k in keys:
        if k in skip:
            continue
        try:
            v = bd[k]
            if type(v).__name__ in ("Vector", "Euler"):
                v = [round(float(x), 6) for x in v]
            elif isinstance(v, float):
                v = round(v, 6)
            elif isinstance(v, (int, bool, str)):
                pass
            elif hasattr(v, "__len__"):
                try:
                    v = H.ser(v)
                except Exception:
                    continue
            out[k] = v
        except Exception:
            pass
    return out


def buildings_snapshot():
    """
    按建筑对象逐个导出 ACA_data。
    重檐/楼阁/抱厦的每个屋面都挂在自己的 building 对象上（名字形如 xxx.上檐），
    各自的 DK / dg_style / chong / 举架 可能不同；
    只存根对象会让配对后的量无法归因（Q33）。
    """
    out = {}
    for o in bpy.data.objects:
        try:
            if o.ACA_data.aca_type != "building":
                continue
        except Exception:
            continue
        try:
            bid = str(o.ACA_data.get("aca_id", ""))
        except Exception:
            bid = ""
        out[o.name] = {"aca_id": bid, "bdata": bdata_snapshot(o)}
    return out


def delete_buildings():
    """清掉所有 aca_type=building 的对象及其子对象，避免累积"""
    victims = []
    for o in bpy.data.objects:
        try:
            if o.ACA_data.aca_type == "building":
                victims.append(o)
        except Exception:
            pass
    for o in victims:
        try:
            bpy.data.objects.remove(o, do_unlink=True)
        except Exception:
            pass
    return len(victims)


def main():
    args = get_args()
    os.makedirs(args["out"], exist_ok=True)
    H.MAXDEPTH = args["depth"]

    H.patch_redraw()

    # maxrec=0 → 不截断：多屋面模板每个 buildTile 的调用都要留，
    # 否则「大连檐长」与「瓦垄数」会来自不同屋面（Q33）
    rec = H.Recorder(maxrec=args["maxrec"], track_ids=True)
    patched = H.install(rec, args["fn"])
    print("[golden] 已挂 %d 个函数" % len(patched))

    names = root_templates()
    if args["only"]:
        names = [n for n in names if any(s in n for s in args["only"])]
    if args["limit"]:
        names = names[:args["limit"]]
    print("[golden] 模板 %d 个: %s" % (len(names), names))

    summary = []
    t_all = time.time()
    for i, name in enumerate(names, 1):
        t0 = time.time()
        rec.log = {}                       # 每次重置，只留本模板
        ok, err = True, None
        b = None
        try:
            delete_buildings()
            b = H.add_building(name)
            if b is None:
                ok, err = False, "建筑对象为空"
        except Exception:
            ok, err = False, traceback.format_exc(limit=3).splitlines()[-1]

        nfn = len(rec.log)
        ncall = sum(v["count"] for v in rec.log.values())
        dt = time.time() - t0
        print("[golden] %2d/%-2d %-22s %s  函数%-3d 调用%-5d %.1fs" % (
            i, len(names), name[:22], "OK " if ok else "FAIL", nfn, ncall, dt))

        rec_out = {
            "template": name,
            "ok": ok,
            "error": err,
            "elapsed_s": round(dt, 2),
            "bdata": bdata_snapshot(b) if b else None,
            "buildings": buildings_snapshot() if b else None,
            "calls": rec.log,
        }
        if not ok:
            rec_out["_traceback"] = traceback.format_exc(limit=6)

        safe = "".join(c if c not in r'\/:*?"<>|' else "_" for c in name)
        p = os.path.join(args["out"], "samples", safe + ".json")
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f:
            json.dump(rec_out, f, ensure_ascii=False, indent=1)

        summary.append({"template": name, "ok": ok, "functions": nfn,
                        "calls": ncall, "elapsed_s": round(dt, 2)})

    delete_buildings()

    sp = os.path.join(args["out"], "summary.json")
    with open(sp, "w", encoding="utf-8") as f:
        json.dump({"total": len(names), "elapsed_s": round(time.time() - t_all, 1),
                   "items": summary}, f, ensure_ascii=False, indent=1)

    okn = sum(1 for s in summary if s["ok"])
    print("[golden] 完成 %d/%d 成功，总耗时 %.1f 分钟" % (
        okn, len(names), (time.time() - t_all) / 60))
    print("[golden] summary → %s" % sp)


if __name__ == "__main__":
    main()

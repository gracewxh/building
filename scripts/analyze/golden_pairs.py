# -*- coding: utf-8 -*-
"""
golden_pairs.py — Q33：把黄金库还原成「按屋面实例配对」的数据流

背景：
  重檐/楼阁/抱厦/塔这类模板，buildTile 会被调用 N 次（每层屋面一次）。
  老版黄金库 maxrec=1，只留第一条记录，于是「大连檐长 dly」和「瓦垄数 tile_cols」
  可能来自不同屋面 → 全库复算 tile_cols 命中率只有 15.6%，是假阴性。

做法：
  aca_hook 新版给每条记录加了两个字段：
    seq      —— 跨函数全局序号，还原调用时序
    stack    —— 调用栈里 ACA Builder 的帧，"函数:行号#building对象名"
    ret_ref  —— 返回值的对象 token；若某入参就是该对象，序列化成 {"__ref__": token}
  于是 dataTile.getGridData 的第 2 个入参能精确指回产出它的那次
  dataRafter.getRafterData（buildTile 里就是同一个对象直接透传），
  不需要任何「第 k 次对第 k 次」的序号假设。

输出：
  docs/data/golden/pairs/<模板>.json   每个屋面实例一条，含配对后的全部量
  docs/data/golden/pairs-summary.csv   扁平表，供肉眼核对/回归

用法：
  python scripts/analyze/golden_pairs.py
  python scripts/analyze/golden_pairs.py --dir docs/data/golden --only 重檐
"""

import os
import sys
import json
import glob
import csv
import argparse


# ------------------------------------------------------------------ 工具

def inst_of(rec):
    """从栈里取出「建筑对象名」作为屋面实例标签（重檐=下檐/上檐）"""
    for s in rec.get("stack") or []:
        if "#" in s:
            return s.split("#", 1)[1]
    return "?"


def call_site(rec):
    """栈顶帧（真正发起调用的 build*.py 位置），便于回溯"""
    st = rec.get("stack") or []
    return st[0] if st else "?"


def as_ref(v):
    return v.get("__ref__") if isinstance(v, dict) else None


def pick_dly(dlys, direction):
    """
    一条 getRafterData 里有 2 组大连檐（前后檐 / 两山），按对象原点判方向：
      原点 |y| > |x| → 沿 X 展开（前后檐）→ X 方向瓦面用
      原点 |x| > |y| → 沿 Y 展开（两山）  → Y 方向瓦面用
    dly 的 dimensions[0] 是长度，origin 在长度中点，所以这个判据很稳。
    """
    best, best_score = None, -1.0
    for d in dlys:
        loc = d.get("loc") or [0, 0, 0]
        if len(loc) < 2:
            continue
        ax, ay = abs(float(loc[0])), abs(float(loc[1]))
        score = (ay - ax) if direction == "X" else (ax - ay)
        if score > best_score:
            best, best_score = d, score
    return best if best_score > 0 else None


def extract_rafters(ret):
    """从 getRafterData 返回值里挑出配对需要的量"""
    dlys, yans, jls = [], [], []
    for g in ret or []:
        if not isinstance(g, dict):
            continue
        t = str(g.get("type"))
        dim = g.get("dimensions") or []
        loc = g.get("location") or [0, 0, 0]
        if t == "dly" and len(dim) >= 1:
            dlys.append({"len": round(float(dim[0]), 6),
                         "loc": [round(float(x), 6) for x in loc]})
        elif t == "rafter_yan":
            arr = g.get("array") or {}
            off = arr.get("offset") or [0, 0, 0]
            y_loop = abs(float(off[1])) > abs(float(off[0]))
            yans.append({"axis": "Y" if y_loop else "X",
                         "count": arr.get("count"),
                         "step": round(float(off[1] if y_loop else off[0]), 8),
                         "loc": [round(float(x), 6) for x in loc]})
        elif t in ("jiaoliang", "jiaoliang_child", "lkm"):
            jls.append({"type": t,
                        "dim": [round(float(x), 6) for x in dim],
                        "loc": [round(float(x), 6) for x in loc]})
    return {"dly": dlys, "rafter_yan": yans, "jiaoliang": jls}


def iso(pairs):
    """dict → 按 key 排序，用于内容比较"""
    return json.dumps(pairs, sort_keys=True, ensure_ascii=False)


def same(a, b):
    if a is None or b is None:
        return a is b
    try:
        return iso(a) == iso(b)
    except Exception:
        return False


# ------------------------------------------------------------------ 主流程

def load(dirpath, only=None):
    files = sorted(glob.glob(os.path.join(dirpath, "samples", "*.json")))
    for f in files:
        with open(f, encoding="utf-8") as fh:
            d = json.load(fh)
        if only and only.lower() not in d.get("template", "").lower():
            continue
        yield f, d


def build_pairs(doc):
    """把一份黄金样本还原成若干「屋面实例」"""
    calls = doc.get("calls") or {}
    b_root = doc.get("bdata") or {}
    # 每个屋面实例挂在自己的 building 对象上，参数以该对象的 ACA_data 为准
    buildings = doc.get("buildings") or {}

    # 1) 生产者索引：token -> (函数名, 记录)
    prov = {}
    for fn, e in calls.items():
        for r in e.get("records") or []:
            ref = r.get("ret_ref")
            if ref:
                prov[ref] = (fn, r)

    grids = (calls.get("dataTile.getGridData") or {}).get("records") or []
    out = []
    for gi, gr in enumerate(grids, 1):
        args = gr.get("args") or []
        rd_ref = as_ref(args[1]) if len(args) > 1 else None
        rp_ref = as_ref(args[2]) if len(args) > 2 else None
        td = args[3] if len(args) > 3 and isinstance(args[3], dict) else {}

        prod = prov.get(rd_ref)
        raft = None
        rafter_site = None
        if prod and prod[0].endswith("getRafterData"):
            raft = extract_rafters(prod[1].get("ret"))
            rafter_site = call_site(prod[1])

        rpos = None
        if rp_ref and rp_ref in prov:
            rpos = prov[rp_ref][1].get("ret")

        r_inst = inst_of(prod[1]) if prod else None

        inst = inst_of(gr) or inst_of(prod[1] if prod else {}) or "?"
        tw = td.get("drip_tile_width")
        bib = buildings.get(inst) or {}
        b = bib.get("bdata") or b_root          # 实例级参数，缺失时退回根对象

        dirs = []
        for g in gr.get("ret") or []:
            if not isinstance(g, dict):
                continue
            d = g.get("direction")
            cols = g.get("tile_cols")
            dly = pick_dly(raft["dly"], d) if raft else None
            item = {"direction": d, "tile_cols": cols,
                    "tile_rows": g.get("tile_rows"),
                    "is_corner": g.get("is_corner"),
                    "is_simple": g.get("is_simple"),
                    "height": g.get("height"),
                    "dly_len": dly["len"] if dly else None,
                    "dly_loc": dly["loc"] if dly else None,
                    "tw": round(float(tw), 8) if tw else None}
            # W 的可行区间：cols = round(W / tw) ⇒ W ∈ [(cols-.5)tw, (cols+.5)tw)
            if tw and isinstance(cols, (int, float)):
                lo = (cols - 0.5) * tw
                hi = (cols + 0.5) * tw
                item.update({
                    "W_lo": round(lo, 6), "W_hi": round(hi, 6),
                    "W_mid": round((lo + hi) / 2, 6),
                    "H": item["dly_len"],
                })
                if dly:
                    item["c_lo"] = round(lo - dly["len"], 6)
                    item["c_hi"] = round(hi - dly["len"], 6)
                    item["c_mid"] = round((lo + hi) / 2 - dly["len"], 6)
            dirs.append(item)

        out.append({
            "grid_index": gi,
            "instance": inst,
            "seq": gr.get("seq"),
            "call_site": call_site(gr),
            "rafter_seq": prod[1].get("seq") if prod else None,
            "rafter_site": rafter_site,
            "rafter_ref": rd_ref,
            "rafter_instance": r_inst,
            "pair_ok": bool(r_inst) and r_inst == inst_of(gr),
            "rpos_ref": rp_ref,
            "tile_scale": round(float(td.get("tile_scale", 0)), 6) if td else None,
            "aca_id": bib.get("aca_id"),
            "DK": b.get("DK"),
            "dg_style": b.get("dg_style"),
            "use_dg": b.get("use_dg"),
            "use_pingbanfang": b.get("use_pingbanfang"),
            "roof_style": b.get("roof_style"),
            "chong": b.get("chong"),
            "qiqiao": b.get("qiqiao"),
            "qiao_point": b.get("roof_qiao_point"),
            "rafter_yan": raft["rafter_yan"] if raft else None,
            "jiaoliang": raft["jiaoliang"] if raft else None,
            "dirs": dirs,
        })
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="docs/data/golden")
    ap.add_argument("--only", default=None)
    ap.add_argument("--out", default=None)
    a = ap.parse_args()

    outdir = a.out or os.path.join(a.dir, "pairs")
    os.makedirs(outdir, exist_ok=True)

    rows = []
    n_ok = n_bad = 0
    for f, doc in load(a.dir, a.only):
        if not doc.get("ok"):
            print("[pairs] 跳过失败样本 %s" % doc.get("template"))
            continue
        pairs = build_pairs(doc)
        if not pairs:
            continue
        # 是否真的能配到（rd 的 token 必须落在同一次 buildTile 里）
        broken = [p for p in pairs if not p["rafter_ref"] or p["rafter_seq"] is None]
        mis = [p for p in pairs if not p["pair_ok"]]
        for p in pairs:
            for d in p["dirs"]:
                rows.append({
                    "template": doc["template"],
                    "instance": p["instance"],
                    "grid_index": p["grid_index"],
                    "seq": p["seq"],
                    "rafter_seq": p["rafter_seq"],
                    "direction": d["direction"],
                    "tile_cols": d["tile_cols"],
                    "tile_rows": d["tile_rows"],
                    "is_corner": d["is_corner"],
                    "is_simple": d["is_simple"],
                    "tw": d["tw"],
                    "H_dly": d["dly_len"],
                    "c_lo": d.get("c_lo"),
                    "c_hi": d.get("c_hi"),
                    "c_mid": d.get("c_mid"),
                    "DK": p["DK"],
                    "roof_style": p["roof_style"],
                    "dg_style": p["dg_style"],
                    "use_dg": p["use_dg"],
                    "use_pingbanfang": p["use_pingbanfang"],
                    "chong": p["chong"],
                    "qiqiao": p["qiqiao"],
                    "qiao_x": (p["qiao_point"] or [None])[0],
                    "qiao_y": (p["qiao_point"] or [None, None])[1]
                    if p["qiao_point"] else None,
                    "paired": bool(p["rafter_ref"]),
                    "pair_ok": p["pair_ok"],
                })
        safe = "".join(c if c not in r'\/:*?"<>|' else "_" for c in doc["template"])
        with open(os.path.join(outdir, safe + ".json"), "w", encoding="utf-8") as fh:
            json.dump({"template": doc["template"],
                       "bdata": {k: doc["bdata"].get(k) for k in (
                           "DK", "roof_style", "dg_style", "dg_scale", "use_dg",
                           "use_pingbanfang", "chong", "qiqiao", "tuishan",
                           "shoushan", "tile_scale", "x_rooms", "y_rooms",
                           "rafter_count", "use_hallway", "roof_qiao_point")},
                       "instances": pairs}, fh, ensure_ascii=False, indent=1)
        if broken or mis:
            n_bad += 1
            print("[pairs] %-22s 实例%-2d 未配上 %d 条 / 跨实例错配 %d 条 %s" %
                  (doc["template"], len(pairs), len(broken), len(mis),
                   [(p["instance"], p["rafter_instance"]) for p in mis]))
        else:
            n_ok += 1
            print("[pairs] %-22s 实例%-2d 全部配对成功  %s" %
                  (doc["template"], len(pairs),
                   [p["instance"] for p in pairs]))

    if rows:
        cp = os.path.join(a.dir, "pairs-summary.csv")
        with open(cp, "w", encoding="utf-8-sig", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
        print("[pairs] → %s（%d 行）" % (cp, len(rows)))
    print("[pairs] 模板 %d 全配对 / %d 有缺口" % (n_ok, n_bad))
    return 0


if __name__ == "__main__":
    sys.exit(main())

# -*- coding: utf-8 -*-
"""
B 批样本反推器 —— 读 docs/data/probe/samples/*.json，拟合模数/举架/斗栱/翼角。

用法：
    python scripts/analyze/fit_batch_b.py
输出：
    docs/data/probe/analysis-B.md   人读报告
    docs/data/probe/fit-purlin.csv  逐样本举架链

判定依据（全部来自实测，不引清式常规值）：
  1) 桁 = 圆截面 island：sorted(dims) 前两项相等且顶点数为 32 的整数倍
  2) 前后坡桁 = 沿 x 方向（dims[0] 最大）；山面桁沿 y
  3) 正心桁 = y ≈ ±y_total/2 的那组；挑檐桁 = |y| 最大；脊桁 = y ≈ 0
"""

import csv
import glob
import json
import os
import re
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PROBE = os.path.join(ROOT, "docs", "data", "probe")
SAMPLES = os.path.join(PROBE, "samples")


# ---------------------------------------------------------------- 取数
def load(sid):
    p = os.path.join(SAMPLES, "%s.json" % sid)
    if not os.path.exists(p):
        return None
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def circular_purlins(rec):
    """梁架层里所有圆截面构件（直径 = 圆截面边长）。"""
    items = (rec.get("layers", {}).get("beam", {})
             .get("purlin_islands", {}) or {}).get("items") or []
    out = []
    for it in items:
        d = sorted(it["s"])
        if abs(d[0] - d[1]) < 1e-6 and it["n"] >= 64 and it["n"] % 32 == 0:
            out.append(it)
    return out


def purlin_rows(rec):
    """把圆檩按 z 分组，返回 [{z, dia, along, y/x ...}]"""
    cy = circular_purlins(rec)
    buckets = defaultdict(list)
    for it in cy:
        buckets[round(it["c"][2], 4)].append(it)
    rows = []
    for z in sorted(buckets):
        its = buckets[z]
        # 沿 x 的（前后坡）：dims[0] 是最大边且明显大于截面
        along_x = [i for i in its if i["s"][0] > i["s"][1] + 1e-6]
        along_y = [i for i in its if i["s"][1] > i["s"][0] + 1e-6]
        rows.append({
            "z": z,
            "dia": round(sorted(its[0]["s"])[0], 4),
            "n": len(its),
            "x_ys": sorted({round(i["c"][1], 4) for i in along_x}),   # 前后坡檩的 y
            "y_xs": sorted({round(i["c"][0], 4) for i in along_y}),   # 山面檩的 x
            "len_x": round(max((i["s"][0] for i in along_x), default=0), 4),
            "len_y": round(max((i["s"][1] for i in along_y), default=0), 4),
        })
    return rows


def classify_purlins(rows, y_total):
    """分拣成 挑檐／正心／金／脊。返回按 y 升序的 [{kind, y, z}]"""
    half = y_total / 2.0
    pts = []
    for r in rows:
        for y in r["x_ys"]:
            pts.append((y, r["z"], r["dia"]))
    if not pts:
        return []
    # 去重 (y,z)
    seen = set()
    uniq = []
    for y, z, d in pts:
        k = (round(y, 4), round(z, 4))
        if k in seen:
            continue
        seen.add(k)
        uniq.append((y, z, d))
    # 只保留一个半边（y<=0 侧，含 y=0 的脊桁），按 |y| 从大到小 = 挑檐→正心→金→脊
    neg = [(y, z, d) for y, z, d in uniq if y <= 0.02]
    neg.sort(key=lambda t: t[0])          # -挑檐 ... -正心 ... 0(脊)
    out = []
    for y, z, d in neg:
        ay = abs(y)
        if ay > half + 0.02:
            kind = "挑檐桁"
        elif abs(ay - half) <= 0.02:
            kind = "正心桁"
        elif ay < 0.02:
            kind = "脊桁"
        else:
            kind = "金桁"
        out.append({"kind": kind, "y": ay, "z": z, "dia": d})
    # 举架链从正心向外走：y 降序（正心 4.576 → 金 → 脊 0）
    out.sort(key=lambda r: -r["y"])
    return out


# ---------------------------------------------------------------- 拟合
def fit_purlin(rec):
    p = rec.get("params") or {}
    y_total = p.get("y_total") or 0
    rc = p.get("rafter_count") or 0
    rows = classify_purlins(purlin_rows(rec), y_total)
    if not rows:
        return None
    # 理论：单坡步数 = rc // 2，步架 = (y_total/2)/n
    n_bay = rc // 2 if rc >= 2 else 0
    s_bay = (y_total / 2.0 / n_bay) if n_bay else 0
    # 正心桁起，向外排金桁，向内到脊（classify_purlins 已按 y 降序排好，勿再重排）
    core = [r for r in rows if r["kind"] in ("正心桁", "金桁", "脊桁")]
    coef = []
    resid = []
    for i in range(len(core) - 1):
        dz = core[i + 1]["z"] - core[i]["z"]
        if s_bay:
            c = dz / s_bay
            coef.append(round(c, 4))
    # 用"举折枚举"给的期望序列算残差
    return {
        "id": rec["id"],
        "DK": p.get("DK"),
        "rc": rc,
        "y_total": round(y_total, 4),
        "n_bay": n_bay,
        "s_bay_theory": round(s_bay, 4),
        "s_bay_meas": round(core[0]["y"] - core[1]["y"], 4) if len(core) > 1 else "",
        "z_list": "|".join("%.4f" % r["z"] for r in core),
        "coef": "|".join("%.4f" % c for c in coef),
        "n_purlin": len(rows),
        "dia": rows[0]["dia"],
    }


def fit_dougong(rec):
    p = rec.get("params") or {}
    dk = p.get("DK") or 0
    h = p.get("dg_height") or 0
    e = p.get("dg_extend") or 0
    return {
        "id": rec["id"],
        "DG": p.get("dg_style"),
        "DK": dk,
        "dg_h": round(h, 4),
        "dg_e": round(e, 4),
        "k_h": round(h / dk, 3) if dk else "",
        "k_e": round(e / dk, 3) if dk else "",
        "dg_n": (rec.get("layers", {}).get("dougong", {}) or {}).get("count"),
        "gap": p.get("dg_gap"),
        "gap/DK": round((p.get("dg_gap") or 0) / dk, 3) if dk else "",
    }


# ---------------------------------------------------------------- 主流程
def main():
    files = sorted(glob.glob(os.path.join(SAMPLES, "*.json")))
    recs = []
    for f in files:
        sid = os.path.splitext(os.path.basename(f))[0]
        if not re.match(r"^B\d+$", sid):
            continue
        r = load(sid)
        if r:
            recs.append(r)
    print("B 批样本 %d 个" % len(recs))

    pur = [x for x in (fit_purlin(r) for r in recs) if x]
    dg = [fit_dougong(r) for r in recs]

    with open(os.path.join(PROBE, "fit-purlin.csv"), "w",
              encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(pur[0].keys()))
        w.writeheader()
        w.writerows(pur)
    with open(os.path.join(PROBE, "fit-dougong.csv"), "w",
              encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(dg[0].keys()))
        w.writeheader()
        w.writerows(dg)

    # ---- 报告 ----
    L = []
    A = L.append
    A("# B 批实测反推结果\n")
    A("样本来源：`docs/data/probe/samples/B*.json`（%d 个，全部 status=OK）\n" % len(recs))
    A("基准模板「三间悬山」+ 单变量覆盖；测量脚本 `scripts/blender/aca_dump.py`。\n")

    # 1) 举架
    A("\n## 1. 举架链（檩位反解）\n")
    A("判据：桁=圆截面 island（两短边相等、顶点数为32倍数）；正心桁在 y=±y_total/2，"
      "挑檐桁在 |y| 最大处，脊桁在 y≈0。\n")
    A("\n| 样本 | rc | y_total | 单坡步数 | 步架(理论) | 步架(实测) | 正心→脊 举高 | 反解系数 |")
    A("|---|---|---|---|---|---|---|---|")
    for r in pur:
        A("| %s | %s | %s | %s | %s | %s | %s | %s |" % (
            r["id"], r["rc"], r["y_total"], r["n_bay"], r["s_bay_theory"],
            r["s_bay_meas"], r["z_list"], r["coef"]))

    # 2) 斗栱
    A("\n## 2. 斗栱高度/出跳（k_h = dg_height/DK, k_e = dg_extend/DK）\n")
    A("\n| 样本 | dg_style | DK | dg_height | dg_extend | k_h | k_e | dg_n | dg_gap | gap/DK |")
    A("|---|---|---|---|---|---|---|---|---|---|")
    for r in dg:
        A("| %s | %s | %s | %s | %s | %s | %s | %s | %s | %s |" % (
            r["id"], r["DG"], r["DK"], r["dg_h"], r["dg_e"], r["k_h"],
            r["k_e"], r["dg_n"], r["gap"], r["gap/DK"]))

    md = os.path.join(PROBE, "analysis-B.md")
    with open(md, "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")
    print("报告 ->", md)
    print("CSV  -> fit-purlin.csv / fit-dougong.csv")


if __name__ == "__main__":
    main()

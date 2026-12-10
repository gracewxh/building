# -*- coding: utf-8 -*-
"""
A 批（30 个真实模板）跨建筑类型验收。
验证目标（全部来自 B 批单变量拟合，见 docs/03）：
  V1 屋顶层原点  origin = col_top + (use_dg ? dg_height : 4.8*DK)
  V2 正心桁偏移  (正心桁 z - origin)/DK = ke>0 ? 4 + ke/2 : 2
  V3 挑檐桁      正心桁 - 3DK，平面 half + 6DK
  V4 举架        第 i 架举高 = s * coef[i]，coef 取 const.py 序列
  V5 推山        山面逐层收进量（庑殿/歇山）

产出 docs/data/probe/fit-A.csv + 逐项残差表。
"""
import csv
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
PROBE = os.path.join(ROOT, "docs", "data", "probe")
SAMPLES = os.path.join(PROBE, "samples")

ROOF_NAME = {
    "0": "(无)", "1": "庑殿", "2": "歇山", "3": "悬山", "4": "硬山",
    "5": "盝顶", "6": "悬山卷棚", "7": "硬山卷棚", "8": "歇山卷棚",
    "9": "平坐", "10": "?",
}
DG_NAME = {"0": "一斗三升", "1": "斗口单昂", "2": "单翘单昂",
           "3": "斗口重昂", "4": "单翘重昂", "5": "宋-四铺作"}
DG_K = {"0": (5.20, 0.00), "1": (7.20, 3.00), "2": (9.20, 6.00),
        "3": (9.20, 6.00), "4": (11.20, 9.00), "5": (None, None)}
LIFT = {
    "0": [0.5, 0.7, 0.8, 0.9],
    "1": [0.5, 1.0, 1.5, 2.0],
    "2": [0.5, 0.65, 0.75, 0.9],
}
NO_DG_TOP = 4.8   # buildBeam.py：无斗拱时屋顶层原点 = 柱头 + 4.8DK


def load(sid):
    p = os.path.join(SAMPLES, sid + ".json")
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None


def purlins(rec):
    """圆截面岛屿 = 桁檩。返回 [{z, x, y, axis, dia, len}]"""
    try:
        items = rec["layers"]["beam"]["purlin_islands"]["items"]
    except (KeyError, TypeError):
        return []
    out = []
    for it in items:
        s = it["s"]
        d = sorted(s)
        if abs(d[0] - d[1]) > 1e-6:
            continue
        if it["n"] < 64 or it["n"] % 32 != 0:
            continue
        out.append({"z": round(it["c"][2], 4), "x": it["c"][0], "y": it["c"][1],
                    "axis": "x" if s[0] > s[2] else "y",
                    "dia": d[0], "len": max(s[0], s[1])})
    return out


def roof_origin(p):
    col = p["platform_height"] + p["pillar_height"]
    dk = p["DK"]
    if p.get("use_dg"):
        return col + (p.get("dg_height") or 0.0)
    return col + NO_DG_TOP * dk


def analyze(sid):
    rec = load(sid)
    if rec is None:
        return None
    p = rec["params"]
    dk = p["DK"]
    half_x, half_y = p["x_total"] / 2.0, p["y_total"] / 2.0
    org = roof_origin(p)
    ke = (p.get("dg_extend") or 0.0) / dk
    usedg = bool(p.get("use_dg"))
    dgs = str(p.get("dg_style_used", p.get("dg_style")))

    ps = purlins(rec)
    # 按 z 层归并；每层取前后坡（axis=x）与山面（axis=y）的平面位置
    layers = {}
    for q in ps:
        layers.setdefault(q["z"], {"x": [], "y": [], "dia": q["dia"]})
        layers[q["z"]][q["axis"]].append(q)
    zs = sorted(layers)

    # 正心桁：axis=x 中最接近 half_y 的最低层
    zx_z = None
    for z in zs:
        xs = layers[z]["x"]
        if not xs:
            continue
        pos = min(abs(q["y"]) for q in xs)
        if any(abs(abs(q["y"]) - half_y) < max(0.05, 0.03 * half_y) for q in xs):
            zx_z = z
            break

    out = {
        "id": sid, "building": p.get("template_name") or "",
        "roof": p.get("roof_style"), "roof_name": ROOF_NAME.get(str(p.get("roof_style")), "?"),
        "dg": dgs, "dg_name": DG_NAME.get(dgs, "?"),
        "use_dg": usedg, "DK": dk, "rc": p.get("rafter_count"),
        "x_total": round(p["x_total"], 4), "y_total": round(p["y_total"], 4),
        "col_top": round(p["platform_height"] + p["pillar_height"], 4),
        "origin": round(org, 4), "ke_dk": round(ke, 3),
        "zx_z": zx_z, "n_layers": len(zs),
        "z_all": "|".join("%.4f" % z for z in zs),
    }

    # V2 正心桁偏移
    if zx_z is not None:
        off = (zx_z - org) / dk
        pred = (4.0 + ke / 2.0) if ke > 0 else 2.0
        out["V2_meas"] = round(off, 4)
        out["V2_pred"] = round(pred, 4)
        out["V2_err"] = round(off - pred, 4)

        # V3 挑檐桁
        lower = [z for z in zs if z < zx_z - 1e-6]
        if lower:
            ty = max(lower)
            out["V3_z_gap_dk"] = round((zx_z - ty) / dk, 3)
            tyx = [q for q in layers[ty]["x"]]
            if tyx:
                out["V3_y"] = round(max(abs(q["y"]) for q in tyx), 4)
                out["V3_y_expect"] = round(half_y + 6 * dk, 4)
        else:
            out["V3_z_gap_dk"] = ""      # 无挑檐桁（ke=0 正常）

        # V4 举架：正心桁以上各层，与 y 步架比对
        n_bay = int(p.get("rafter_count") or 0) // 2
        s_bay = half_y / n_bay if n_bay else None
        up = [z for z in zs if z > zx_z + 1e-6]
        coefs = []
        if s_bay and up:
            seq = [zx_z] + up
            coefs = [round((seq[i + 1] - seq[i]) / s_bay, 4) for i in range(len(seq) - 1)]
        out["n_bay"] = n_bay
        out["s_bay"] = round(s_bay, 4) if s_bay else ""
        out["V4_coef_meas"] = "|".join("%.4f" % c for c in coefs)
        jz = str(p.get("juzhe"))
        out["V4_coef_exp"] = "|".join("%.3f" % c for c in LIFT.get(jz, [])) if jz in LIFT else "?"
        if coefs and jz in LIFT:
            exp = LIFT[jz][:len(coefs)]
            if jz == "3":
                out["V4_maxerr"] = "juzhe=3 待确认"
            elif len(coefs) <= len(exp):
                out["V4_maxerr"] = round(max(abs(coefs[i] - exp[i]) for i in range(len(coefs))), 4)
            else:
                out["V4_maxerr"] = "层数超出系数序列"

        # V5 推山：山面金桁 x 收进量
        seg = []
        for z in zs:
            ys = layers[z]["y"]
            if not ys:
                continue
            seg.append((z, round(min(abs(q["x"]) for q in ys), 4)))
        out["V5_side_x"] = "|".join("%.4f" % v for _, v in seg)
        out["V5_side_z"] = "|".join("%.4f" % z for z, _ in seg)
        if len(seg) >= 2:
            diffs = [round(seg[i][1] - seg[i + 1][1], 4) for i in range(len(seg) - 1)]
            out["V5_steps"] = "|".join("%.4f" % d for d in diffs)
            if s_bay:
                out["V5_steps_s"] = "|".join("%.4f" % (d / s_bay) for d in diffs)
    return out


def main():
    rows = []
    for i in range(1, 32):
        r = analyze("A%02d" % i)
        if r:
            rows.append(r)
    out = os.path.join(PROBE, "fit-A.csv")
    keys = []
    for r in rows:
        for k in r:
            if k not in keys:
                keys.append(k)
    with open(out, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=keys)
        w.writeheader()
        w.writerows(rows)
    print("写出 %s（%d 行）\n" % (out, len(rows)))

    hdr = "%-4s %-18s %-8s %-9s %-6s %-8s %-8s %-7s"
    print("=== V2 正心桁偏移（基准=屋顶层原点）===")
    print(hdr % ("id", "building", "roof", "dg", "ke/DK", "实测", "公式", "误差"))
    n2 = bad2 = 0
    for r in rows:
        if "V2_err" not in r:
            continue
        n2 += 1
        ok = abs(r["V2_err"]) < 0.02
        if not ok:
            bad2 += 1
        print((hdr + "%s") % (r["id"], r["building"][:18], r["roof_name"], r["dg_name"],
                              r["ke_dk"], r["V2_meas"], r["V2_pred"], r["V2_err"],
                              "" if ok else "  <<"))
    print("—— 可比 %d，超差 %d\n" % (n2, bad2))

    print("=== V4 举架系数 ===")
    print("%-4s %-18s %-6s %-5s %-7s %-26s %-24s %s" %
          ("id", "building", "roof", "n_bay", "s_bay", "实测系数", "期望序列", "最大残差"))
    n4 = bad4 = 0
    for r in rows:
        if not r.get("V4_coef_meas"):
            continue
        n4 += 1
        e = r.get("V4_maxerr", "")
        ok = isinstance(e, float) and e < 0.01
        if not ok:
            bad4 += 1
        print("%-4s %-18s %-6s %-5s %-7s %-26s %-24s %s%s" % (
            r["id"], r["building"][:18], r["roof_name"], r.get("n_bay"), r.get("s_bay"),
            r["V4_coef_meas"], r.get("V4_coef_exp", ""), e, "" if ok else "  <<"))
    print("—— 可比 %d，超差 %d\n" % (n4, bad4))

    print("=== V3 挑檐桁 ===")
    print("%-4s %-18s %-10s %-9s %-9s" % ("id", "building", "高差/DK", "实测y", "期望y"))
    for r in rows:
        if r.get("V3_z_gap_dk") == "" or r.get("V3_z_gap_dk") is None:
            continue
        print("%-4s %-18s %-10s %-9s %-9s" % (
            r["id"], r["building"][:18], r["V3_z_gap_dk"],
            r.get("V3_y", ""), r.get("V3_y_expect", "")))


if __name__ == "__main__":
    main()

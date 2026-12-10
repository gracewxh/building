# -*- coding: utf-8 -*-
"""
S1–S7 全量验收：把 A 批 29 个真实建筑 + B 批 99 个单变量样本一起过一遍。
每条规则给出「实测 / 公式预测 / 残差」，超阈值标 <<。

规则清单（编号与 docs/04 一致）：
  S1 屋顶层原点   origin = col_top + (use_dg ? dg_height + (pbf?2DK:0) : 4.8*DK)
  S2 挑檐桁       z = origin + 2DK，平面 = half + dg_extend
  S3 正心桁       z = origin + (2 + ke/2)DK；ke=0 时无挑檐桁，正心即 +2DK
  S4 举架         举高 = 步架 × coef[i]；廊步 = 最外柱距，其余均分
  S5 推山（庑殿） 山面第 k 层 x = half_x - s*Σts^j；脊半长 = half_x - s*Σ_{j<n}ts^j + 2.6DK
  S6 收山（歇山） 脊长 = x_total - 2*shoushan
  S7 翼角         Δ冲 = chong*椽径；起翘 = (qiqiao-0.5)*椽径

产出 docs/data/probe/verify-A.csv / verify-B.csv + 控制台验收表。
"""
import csv
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
PROBE = os.path.join(ROOT, "docs", "data", "probe")
SAMPLES = os.path.join(PROBE, "samples")

RUAN = 1.5      # YUANCHUAN_D，椽径（DK）
HENG = 4.0      # HENG_COMMON_D，檩径（DK）
LIFT = {"0": [0.5, 0.7, 0.8, 0.9],
        "1": [0.5, 1.0, 1.5, 2.0],
        "2": [0.5, 0.65, 0.75, 0.9]}
KUANPENG = ("6", "7", "8")   # 悬山/硬山/歇山卷棚
LUDING = "5"


def load(sid):
    p = os.path.join(SAMPLES, sid + ".json")
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None


def purlins(rec):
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


def layers_of(ps):
    """{z: {'x':[purlins沿x], 'y':[沿y]}}"""
    lay = {}
    for q in ps:
        lay.setdefault(q["z"], {"x": [], "y": []})[q["axis"]].append(q)
    return lay


def step_bay(p, half_y, n, dk):
    """
    S4 步架序列（从正心往脊逐架）。
    卷棚顶（roof 6/7/8）：前后坡在 ±6DK 处收头，步架 = (half_y - 6DK)/n
    有廊（use_hallway）：檐步 = 最外柱距（廊深），其余 = (half_y - 廊步)/(n-1)
    其余：均分 half_y/n
    """
    if n <= 0:
        return []
    if str(p.get("roof_style")) in KUANPENG:
        return [(half_y - 6.0 * dk) / n] * n
    if p.get("use_hallway") and n >= 2:
        outer = outermost_bay(p)
        if outer and outer < half_y:
            rest = (half_y - outer) / (n - 1)
            return [outer] + [rest] * (n - 1)
    return [half_y / n] * n


def outermost_bay(p):
    """按 data.py 柱网规则（明文可读部分）重建 y 柱位，取最外两排间距。"""
    yr = int(p.get("y_rooms") or 1)
    y1 = p.get("y_1") or 0
    y2 = p.get("y_2") or 0
    y3 = p.get("y_3") or 0
    if yr <= 0 or y1 <= 0:
        return None
    if yr % 2 == 1:
        off = y1 / 2
        ny = [-off, off]
        cj = yr - 3 if yr > 3 else yr - 1
        for k in range(1, int(cj / 2) + 1):
            off = y1 / 2 + y2 * k
            ny += [-off, off]
        if yr > 3:
            off += y3
            ny += [-off, off]
    else:
        ny = [-y1, 0, y1]
        cj = yr - 4 if yr > 4 else yr - 2
        for k in range(1, int(cj / 2) + 1):
            off = y1 + y2 * k
            ny += [-off, off]
        if yr > 4:
            off += y3
            ny += [-off, off]
    ny = sorted(set(round(v, 4) for v in ny))
    if len(ny) < 2:
        return None
    return round(ny[-1] - ny[-2], 4)


def check(sid):
    rec = load(sid)
    if rec is None:
        return None
    p = rec["params"]
    dk = p["DK"]
    rs = str(p.get("roof_style"))
    dgs = str(p.get("dg_style_used", p.get("dg_style")))
    usedg = bool(p.get("use_dg"))
    col_top = p["platform_height"] + p["pillar_height"]
    pbf = bool(p.get("use_pingbanfang"))
    if usedg:
        origin = col_top + (p.get("dg_height") or 0.0) + (2.0 * dk if pbf else 0.0)
    else:
        origin = col_top + 4.8 * dk
    ke = (p.get("dg_extend") or 0.0) / dk
    half_x, half_y = p["x_total"] / 2.0, p["y_total"] / 2.0
    rc = int(p.get("rafter_count") or 0)
    n = rc // 2
    ts = p.get("tuishan")
    ts = 0.9 if ts is None else float(ts)
    sh = float(p.get("shoushan") or 0.0)

    lay = layers_of(purlins(rec))
    zs = sorted(lay)
    r = {"id": sid, "building": p.get("template_name") or "", "roof": rs,
         "dg": dgs, "use_dg": usedg, "DK": dk, "ke_dk": round(ke, 3),
         "col_top": round(col_top, 4), "origin": round(origin, 4),
         "x_total": round(p["x_total"], 4), "y_total": round(p["y_total"], 4),
         "rc": rc, "n_bay": n, "tuishan": ts, "shoushan": sh,
         "z_layers": len(zs), "z_all": "|".join("%.4f" % z for z in zs)}

    # 正心桁：沿 x 中 |y| ≈ half_y 的最低层
    zx = None
    tol = max(0.05, 0.03 * half_y)
    for z in zs:
        if any(abs(abs(q["y"]) - half_y) < tol for q in lay[z]["x"]):
            zx = z
            break
    if zx is None:
        r["note"] = "无正心桁候选"
        return r
    r["zx_z"] = zx

    # S3 正心桁标高
    below = [z for z in zs if z < zx - 1e-6]
    ty = max(below) if below else None
    if ty is None:                             # ke=0：只有一层檐檩
        pred_zx = origin + 2.0 * dk
        r["S3_meas"] = round((zx - origin) / dk, 4)
        r["S3_pred"] = 2.0
        r["S3_err"] = round((zx - origin) / dk - 2.0, 4)
        r["S2_meas"] = ""
    else:
        r["S2_meas"] = round((ty - origin) / dk, 4)
        r["S2_pred"] = 2.0
        r["S2_err"] = round(r["S2_meas"] - 2.0, 4)
        # 挑檐桁平面出挑
        txy = max(abs(q["y"]) for q in lay[ty]["x"])
        r["S2_y_meas"] = round(txy - half_y, 4)
        r["S2_y_pred"] = round((p.get("dg_extend") or 0.0), 4)
        r["S2_y_err"] = round(r["S2_y_meas"] - r["S2_y_pred"], 4)
        r["S3_meas"] = round((zx - ty) / dk, 4)
        r["S3_pred"] = round(ke / 2.0, 4)
        r["S3_err"] = round(r["S3_meas"] - r["S3_pred"], 4)
        r["S3_abs"] = round((zx - origin) / dk, 4)
        r["S3_abs_pred"] = round(2.0 + ke / 2.0, 4)

    # S4 举架
    up = [z for z in zs if z > zx + 1e-6]
    bays = step_bay(p, half_y, n, dk)
    if up and bays and len(up) == len(bays):
        meas = [round(up[i] - (zx if i == 0 else up[i - 1]), 5) for i in range(len(up))]
        coef = LIFT.get(str(p.get("juzhe")))
        if coef and len(bays) <= len(coef):
            pred = [round(bays[i] * coef[i], 5) for i in range(len(bays))]
            r["S4_meas"] = "|".join("%.4f" % v for v in meas)
            r["S4_pred"] = "|".join("%.4f" % v for v in pred)
            r["S4_err"] = round(max(abs(meas[i] - pred[i]) for i in range(len(pred))), 5)
        else:
            r["S4_meas"] = "|".join("%.4f" % v for v in meas)
            r["S4_pred"] = "juzhe=%s 待确认" % p.get("juzhe")
    elif up:
        r["S4_meas"] = "层数 %d ≠ 架数 %d" % (len(up), len(bays))

    # S5 推山 / S6 收山
    ridge = [q for q in purlins(rec) if q["z"] == max(zs) and q["axis"] == "x"]
    if ridge and n > 0:
        L = max(q["len"] for q in ridge)
        if rs == "1":                          # 庑殿：推山，收进用各自步架
            bays5 = step_bay(p, half_y, n, dk)
            pred = 2 * (half_x - sum(bays5[j] * ts ** j for j in range(n)) + 2.6 * dk)
            r["S5_meas"] = round(L, 4)
            r["S5_pred"] = round(pred, 4)
            r["S5_err"] = round(L - pred, 4)
        elif rs in ("2", "8"):                 # 歇山：收山
            pred = p["x_total"] - 2 * sh
            r["S6_meas"] = round(L, 4)
            r["S6_pred"] = round(pred, 4)
            r["S6_err"] = round(L - pred, 4)
    return r


def main():
    rows = []
    for i in range(1, 32):
        c = check("A%02d" % i)
        if c:
            rows.append(c)
    for i in range(1, 100):
        c = check("B%02d" % i)
        if c:
            rows.append(c)

    for tag in ("A", "B"):
        sub = [x for x in rows if x["id"].startswith(tag)]
        if not sub:
            continue
        keys = []
        for x in sub:
            for k in x:
                if k not in keys:
                    keys.append(k)
        with open(os.path.join(PROBE, "verify-%s.csv" % tag), "w",
                  encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=keys)
            w.writeheader()
            w.writerows(sub)

    def show(title, key, pred, unit, tol, filt=None):
        print("\n=== %s（单位 %s，容差 %s）===" % (title, unit, tol))
        print("%-5s %-20s %-6s %-10s %-10s %-10s %s" %
              ("id", "building", "roof", "实测", "公式", "残差", ""))
        ok = bad = 0
        for x in rows:
            if x.get(key) in (None, ""):
                continue
            if filt and not filt(x):
                continue
            e = x.get(key.replace("_meas", "_err"), "")
            if e == "":
                continue
            ok += 1
            good = abs(e) <= tol
            if not good:
                bad += 1
            print("%-5s %-20s %-6s %-10s %-10s %-10s %s" % (
                x["id"], (x["building"] or "")[:20], x["roof"],
                x["S%d_meas" % pred[0]] if False else x.get(key), x.get(pred), e,
                "" if good else "  <<"))
        print("—— 可比 %d，超差 %d，通过率 %.1f%%" %
              (ok, bad, 100.0 * (ok - bad) / ok if ok else 0))

    show("S2 挑檐桁标高", "S2_meas", "S2_pred", "DK", 0.05)
    show("S2b 挑檐桁平面出挑", "S2_y_meas", "S2_y_pred", "m", 0.05)
    show("S3 正心桁标高", "S3_meas", "S3_pred", "DK", 0.05)
    show("S4 举架（逐架举高）", "S4_meas", "S4_pred", "m", 0.02)
    show("S5 推山（庑殿脊长）", "S5_meas", "S5_pred", "m", 0.02, lambda x: x["roof"] == "1")
    show("S6 收山（歇山脊长）", "S6_meas", "S6_pred", "m", 0.02, lambda x: x["roof"] in ("2", "8"))


if __name__ == "__main__":
    main()

"""
verify_purlin.py — 用「柱网 + 步架 + 举架」正算 getPurlinPos，与黄金库逐点比对

规则（docs/04 §1/§2/§3/§4/§5）：
  origin 不下传到檩位（檩位记录本身就是相对 origin 的偏移）
  挑檐桁 : ( half_x + outX , half_y + dg_extend , 2·DK )
  正心桁 : ( half_x        , half_y            , 2·DK + dg_extend/2 )
  第 k 架 : y = half_y − Σ_{i<k} s_i
            z = z_正心 + Σ_{i<k} s_i·coef[i]
            x = 山面（庑殿推山 / 悬山硬山固定 / 歇山混合）

用法：python scripts/analyze/verify_purlin.py [--dir docs/data/golden]
"""

import argparse
import glob
import json
import math
import os
import sys

LIFT = {
    0: [0.5, 0.7, 0.8, 0.9],
    1: [0.5, 1.0, 1.5, 2.0],
    2: [0.5, 0.65, 0.75, 0.9],
    3: None,  # 由 roof_height 反解，规则未定（Q22）
}


def net_x(b):
    x_rooms, x1, x2, x3, x4 = b["x_rooms"], b["x_1"], b["x_2"], b["x_3"], b["x_4"]
    off = x1 / 2
    net = [-off, off]
    cj = x_rooms - 5 if x_rooms > 5 else (x_rooms - 3 if x_rooms > 3 else x_rooms - 1)
    for n in range(1, int(cj / 2) + 1):
        off = x1 / 2 + x2 * n
        net.append(off)
        net.insert(0, -off)
    if x_rooms >= 5:
        off += x3
        net.append(off)
        net.insert(0, -off)
    if x_rooms >= 7:
        off += x4
        net.append(off)
        net.insert(0, -off)
    return net


def net_y(b):
    y_rooms, y1, y2, y3 = b["y_rooms"], b["y_1"], b["y_2"], b["y_3"]
    net = []
    if y_rooms % 2 == 1:
        off = y1 / 2
        net = [-off, off]
        cj = y_rooms - 3 if y_rooms > 3 else y_rooms - 1
        for n in range(1, int(cj / 2) + 1):
            off = y1 / 2 + y2 * n
            net.append(off)
            net.insert(0, -off)
        if y_rooms > 3:
            off += y3
            net.append(off)
            net.insert(0, -off)
    else:
        off = y1
        net = [-off, 0, off]
        cj = y_rooms - 4 if y_rooms > 4 else y_rooms - 2
        for n in range(1, int(cj / 2) + 1):
            off = y1 + y2 * n
            net.append(off)
            net.insert(0, -off)
        if y_rooms > 4:
            off += y3
            net.append(off)
            net.insert(0, -off)
    return sorted(net)


def steps_of(b, half_y, n, outer_bay_y):
    """三段式步架（docs/04 §4.2）"""
    dk = b["DK"]
    rs = int(b["roof_style"])
    if rs in (6, 7, 8):                       # 卷棚族
        s = (half_y - 6 * dk) / n
        return [s] * n
    if b.get("use_hallway") and n >= 2:       # 有廊：首架 = 最外柱距
        s0 = outer_bay_y
        s = (half_y - s0) / (n - 1)
        return [s0] + [s] * (n - 1)
    return [half_y / n] * n


def coefs_of(b, n):
    jz = int(b["juzhe"])
    if jz == 3:
        return None
    c = LIFT[jz]
    return [c[i] if i < len(c) else c[-1] for i in range(n)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="docs/data/golden")
    ap.add_argument("--tol", type=float, default=1e-5)
    a = ap.parse_args()

    rows = []
    seen = set()
    for f in sorted(glob.glob(os.path.join(a.dir, "samples", "*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        if not d.get("ok"):
            continue
        c = (d.get("calls") or {}).get("dataPurlin.getPurlinPos")
        if not c:
            continue
        for rec in c["records"]:
            pts = rec["ret"]
            inst = rec["stack"][0].split("#")[-1] if rec.get("stack") else "?"
            bib = (d.get("buildings") or {}).get(inst) or {}
            b = bib.get("bdata") or d["bdata"]
            key = (d["template"], inst, json.dumps(pts))
            if key in seen:
                continue
            seen.add(key)
            rows.append((d["template"], inst, b, pts))

    print("%-22s %-14s %-3s %-8s %s" % ("template", "instance", "pts", "maxErr", "detail"))
    ok = bad = 0
    stat = {}
    detail_fail = []
    for tpl, inst, b, pts in rows:
        nx, ny = net_x(b), net_y(b)
        half_x = (nx[-1] - nx[0]) / 2
        half_y = (ny[-1] - ny[0]) / 2
        outer_y = ny[-1] - ny[-2] if len(ny) > 1 else 0
        dk = b["DK"]
        rc = int(b["rafter_count"])
        n = rc // 2
        rs = int(b["roof_style"])
        ss = steps_of(b, half_y, n, outer_y)
        cs = coefs_of(b, n)
        dg_ext = b["dg_extend"]

        exp = []
        # 0 挑檐桁（dg_extend=0 时不存在：一斗三升 / 硬山无斗栱）
        if dg_ext > 1e-9:
            exp.append((None, half_y + dg_ext, 2 * dk))
        # 1..n 各檩
        y = half_y
        # 正心桁 z = 2DK + dg_extend × coef[0]（不是 dg_extend/2！）
        c0 = 0.5 if cs is None else cs[0]
        z = 2 * dk + dg_ext * c0
        exp.append((half_x, y, z))
        for k in range(1, n + 1):
            y -= ss[k - 1]
            if cs is None:
                z = None
            else:
                z = z + ss[k - 1] * cs[k - 1] if z is not None else None
            exp.append((None, y, z))

        if len(exp) != len(pts):
            print("%-22s %-14s %-3d %-8s 点数不符 期望%d 实得%d" %
                  (tpl[:22], inst[-14:], len(pts), "-", len(exp), len(pts)))
            bad += 1
            detail_fail.append((tpl, inst, "count", len(exp), len(pts)))
            continue

        err = 0.0
        where = ""
        for i, (p, e) in enumerate(zip(pts, exp)):
            # y
            dy = abs(p[1] - e[1])
            if dy > err:
                err, where = dy, "y@%d" % i
            # z
            if e[2] is not None:
                dz = abs(p[2] - e[2])
                if dz > err:
                    err, where = dz, "z@%d" % i

        key = "%d/%s/%s" % (rs, "hallway" if b.get("use_hallway") else "-", "jz%d" % int(b["juzhe"]))
        st = stat.setdefault(key, [0, 0])
        if err <= a.tol:
            ok += 1
            st[0] += 1
        else:
            st[1] += 1
            bad += 1
            detail_fail.append((tpl, inst, where, err, [(round(p[1], 5), round(p[2], 5)) for p in pts]))
            print("%-22s %-14s %-3d %.6f   %s" % (tpl[:22], inst[-14:], len(pts), err, where))

    print()
    print("通过 %d / %d  (%.1f%%), 失败 %d" % (ok, ok + bad, 100 * ok / max(1, ok + bad), bad))
    print("\n--- 按 roof_style / hallway / juzhe 分组 ---")
    for k in sorted(stat):
        a, c = stat[k]
        print("  %-18s %2d/%2d" % (k, a, a + c))
    if detail_fail:
        print("\n--- 失败明细 ---")
        for x in detail_fail[:15]:
            print("  ", x[0], x[1], x[2], x[3])


if __name__ == "__main__":
    main()

# -*- coding: utf-8 -*-
"""aca_nsweep.py — 找出「翼角椽根数 n 到底被哪些参数控制」

做法：加载基准建筑 → 拿一份合法 bData → 对每个数值键单独乘 0.75 / 1.25
（其余全部保持原值）→ 重跑数据层 → 记下 n 与扇形几何。最后还原。

这不是拟合，是**排除法**：只要某个键在两档扰动下 n 都不动，
就可以把「n 由它决定」这条假设划掉，省掉后面几十小时的盲拟合。

用法：
  blender --background --python aca_nsweep.py -- --base "五间歇山" --out docs/data/nsweep
  blender --background --python aca_nsweep.py -- --base "九间庑殿周围廊" --mults 0.7,1.3 --out ...
"""
import importlib
import json
import os
import sys
import traceback

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

import aca_hook as H          # noqa: E402
import aca_param_probe as P   # noqa: E402

SKIP = {'tile_width', 'tile_length', 'tile_width_real', 'shoushan',
        'tile_scale'}  # 回写量 / 派生量，不算输入


def get_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    a = {"base": "五间歇山", "out": r"D:/桌面/blender古建筑/docs/data/nsweep",
         "mults": "0.75,1.25"}
    i = 0
    while i < len(argv):
        if argv[i] == "--base" and i + 1 < len(argv):
            a["base"] = argv[i + 1]; i += 2
        elif argv[i] == "--out" and i + 1 < len(argv):
            a["out"] = argv[i + 1]; i += 2
        elif argv[i] == "--mults" and i + 1 < len(argv):
            a["mults"] = argv[i + 1]; i += 2
        else:
            i += 1
    return a


def numeric_keys(bd):
    out = []
    try:
        keys = list(bd.keys())
    except Exception:
        return out
    for k in keys:
        if k in SKIP:
            continue
        try:
            v = bd[k]
        except Exception:
            continue
        if isinstance(v, bool):
            continue
        if isinstance(v, (int, float)):
            out.append((k, v))
    return out


def feats(res):
    """从一次 pipeline 结果里抽出翼角的关键几何量（全部按 DK 归一）"""
    corner = res.get('corner') or []
    rafter = res.get('rafter') or []
    cr = [x for x in corner if x.get('type') == 'corner_rafter']
    cv = [x for x in corner if x.get('type') == 'corner_rafter_curve']
    jl = [x for x in rafter if x.get('type') == 'jiaoliang']
    yans = [x for x in rafter if x.get('type') == 'rafter_yan' and x.get('array')]
    if not cr or not cv or not jl:
        return None
    cv = cv[0]
    dk = cv['offset'][0] / 0.75
    pe = jl[0]['pEnd']
    ps = jl[0]['pStart']
    c3 = cv['curve_points'][3]
    yans.sort(key=lambda x: -x['array']['count'])
    y = yans[0]['array']
    sp = (y['offset'][0] ** 2 + y['offset'][1] ** 2) ** 0.5
    S0 = cr[0]['start_point']
    Sn = cr[-1]['start_point']
    E0 = cr[0]['end_point']
    En = cr[-1]['end_point']
    return dict(n=len(cr), DK=round(dk, 6),
                A=round((c3[0] - pe[0]) / dk, 4),
                Lp=round(((ps[0] - pe[0]) ** 2 + (ps[1] - pe[1]) ** 2) ** 0.5 / dk, 4),
                sp=round(sp / dk, 4),
                span=round((En[0] - E0[0]) / dk, 4),
                dtail=round(((Sn[0] - S0[0]) ** 2 + (Sn[1] - S0[1]) ** 2) ** 0.5 / dk, 4))


def main():
    a = get_args()
    os.makedirs(a["out"], exist_ok=True)
    mults = [float(x) for x in a["mults"].split(",") if x.strip()]
    H.patch_redraw()

    print("[nsw] 建基准建筑: %s" % a["base"])
    b = H.add_building(a["base"])
    if b is None:
        print("[nsw] !! 建建筑失败")
        return
    bd = b.ACA_data
    M = P.mods()

    base = P.pipeline(M, bd)
    f0 = feats(base)
    print("[nsw] 基准 n=%s  A=%s  sp=%s  span=%s" % (
        f0 and f0['n'], f0 and f0['A'], f0 and f0['sp'], f0 and f0['span']))

    keys = numeric_keys(bd)
    print("[nsw] 数值键 %d 个，每个乘 %s" % (len(keys), mults))

    rows = []
    for k, v in keys:
        for m in mults:
            if abs(v) < 1e-9:
                continue
            rec = {"key": k, "orig": round(float(v), 6), "mult": m,
                   "to": round(float(v) * m, 6)}
            try:
                bd[k] = float(v) * m
                r = P.pipeline(M, bd)
                f = feats(r)
                rec.update(f or {"n": None})
                if not f:
                    rec["err"] = (r.get('corner_error') or r.get('rafter_error') or '')[-200:]
            except Exception:
                rec["err"] = traceback.format_exc(limit=2)[-300:]
            finally:
                try:
                    bd[k] = v
                except Exception:
                    pass
            rows.append(rec)

    base_n = f0['n'] if f0 else None
    moved = [r for r in rows if r.get('n') is not None and r['n'] != base_n]
    same = [r for r in rows if r.get('n') == base_n]
    dead = [r for r in rows if r.get('n') is None]

    print("\n[nsw] === 会让 n 变化的键 (%d) ===" % len(moved))
    for r in moved:
        print("  %-18s %10s x%-5s -> %10s   n=%s  A=%s sp=%s" % (
            r['key'], r['orig'], r['mult'], r['to'], r['n'],
            r.get('A'), r.get('sp')))

    print("\n[nsw] === n 不变的键 (%d) ===" % len(same))
    for r in same:
        print("  %-18s %10s x%-5s -> %10s   A=%s sp=%s" % (
            r['key'], r['orig'], r['mult'], r['to'], r.get('A'), r.get('sp')))

    if dead:
        print("\n[nsw] === 跑失败/无翼角 (%d) ===" % len(dead))
        for r in dead[:20]:
            print("  %-18s %10s x%-5s   %s" % (r['key'], r['orig'], r['mult'],
                                               (r.get('err') or '')[:90].replace("\n", " ")))

    p = os.path.join(a["out"], "nsweep-%s.json" % a["base"])
    with open(p, "w", encoding="utf-8") as fh:
        json.dump({"base": a["base"], "base_feats": f0, "rows": rows},
                  fh, ensure_ascii=False, indent=1)
    print("\n[nsw] → %s" % p)


if __name__ == '__main__':
    main()

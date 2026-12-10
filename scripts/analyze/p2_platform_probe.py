"""台明 getTaimingData 全字段反推探针 v2。"""
import json, glob
from collections import Counter

STEP_H = 0.16


def inst_of(rec):
    s = (rec.get('stack') or [''])[0]
    return s.split('#')[-1] if '#' in s else s


def net_of(doc, inst):
    gf = doc['calls'].get('dataBuilding.getFloorData')
    if not gf:
        return None
    for rec in gf['records']:
        if inst_of(rec) == inst or any(inst in str(x) for x in (rec.get('stack') or [])):
            r = rec['ret']
            if isinstance(r, list) and len(r) == 2 and isinstance(r[0], list):
                return r[0], r[1]
    return None


def stone_width(b):
    sw = b['platform_extend'] - b['pillar_diameter']
    if sw < 0:
        sw = 0
    sw_max = 2.4 * 6 * b['DK']
    return min(sw, sw_max)


def load():
    rows = []
    for f in sorted(glob.glob('docs/data/golden2/samples/*.json')):
        doc = json.load(open(f, encoding='utf-8'))
        c = doc['calls'].get('dataPlatform.getTaimingData')
        if not c:
            continue
        for rec in c['records']:
            inst = inst_of(rec)
            b = doc.get('buildings', {}).get(inst, {}).get('bdata') or doc['bdata']
            nxny = net_of(doc, inst)
            if not nxny:
                continue
            d = {}
            for x in rec['ret']:
                d.setdefault(x['type'], []).append(x)
            rows.append((doc['template'], inst, b, nxny[0], nxny[1], d))
    return rows


def cmp(name, inst, got, loc, dim):
    gd = got['dimensions']
    gl = got['location']
    return (
        max(abs(gd[i] - dim[i]) for i in range(3)),
        max(abs(gl[i] - loc[i]) for i in range(3)),
    )


rows = load()
print(f"总记录: {len(rows)}")

# --- floor / earth 复核 ---
print("\n=== floor / earth 复核 ===")
stats = Counter()
for name, inst, b, nx, ny, d in rows:
    pe, ph, pd, dk = b['platform_extend'], b['platform_height'], b['pillar_diameter'], b['DK']
    xt, yt = nx[-1] - nx[0], ny[-1] - ny[0]
    sw = stone_width(b)
    pw, pdep = 2 * pe + xt, 2 * pe + yt
    fl = d['floor'][0]
    de, lo = cmp(name, inst, fl, [0, 0, ph - STEP_H / 2], [pw - 2 * sw, pdep - 2 * sw, STEP_H])
    stats['floor'] += 1 if max(de, lo) <= 1e-5 else 0
    if 'earth' in d:
        ea = d['earth'][0]
        h = ph - 0.23
        if h <= 0:
            stats['earth_nogen'] += 1
        else:
            width = xt + 2 * pd + 2 * (pe - pd) - 2 * STEP_H - 0.02
            depth = yt + 2 * pd + 2 * (pe - pd) - 2 * STEP_H - 0.02
            de, lo = cmp(name, inst, ea, [0, 0, 0.06 + h / 2], [width, depth, h])
            stats['earth'] += 1 if max(de, lo) <= 1e-5 else 0
            stats['earth_tot'] += 1
print(dict(stats))

# --- corner ---
print("\n=== corner（埋头角柱）===")
errs = []
ncorner = 0
for name, inst, b, nx, ny, d in rows:
    if 'corner' not in d:
        continue
    ncorner += 1
    pe, ph, dk = b['platform_extend'], b['platform_height'], b['DK']
    xt, yt = nx[-1] - nx[0], ny[-1] - ny[0]
    sw = stone_width(b)
    pw, pdep = 2 * pe + xt, 2 * pe + yt
    h = ph - STEP_H - 0.05
    co = d['corner'][0]
    loc = [pw / 2 - sw / 2, pdep / 2 - sw / 2, ph - STEP_H - h / 2]
    dim = [sw, sw, h]
    de, lo = cmp(name, inst, co, loc, dim)
    errs.append((max(de, lo), name, inst, de, lo, co['dimensions'], co['location'], dim, loc))
errs.sort(reverse=True)
for e in errs[:6]:
    print(f"  {e[1]}/{e[2]:14s} max={e[0]:.6f} ddim={e[3]:.6f} dloc={e[4]:.6f}")
    print(f"      got dim={[round(x,5) for x in e[5]]} loc={[round(x,5) for x in e[6]]}")
    print(f"      pred dim={[round(x,5) for x in e[7]]} loc={[round(x,5) for x in e[8]]}")
print(f"  corner 通过: {sum(1 for e in errs if e[0] <= 1e-5)}/{ncorner}")

# --- around（陡板）---
print("\n=== around（陡板）===")
for name, inst, b, nx, ny, d in rows:
    if 'around' not in d:
        continue
    print(f"  --- {name}/{inst}  {len(d['around'])} 件 ---")
    pe, ph, dk = b['platform_extend'], b['platform_height'], b['DK']
    xt, yt = nx[-1] - nx[0], ny[-1] - ny[0]
    sw = stone_width(b)
    pw, pdep = 2 * pe + xt, 2 * pe + yt
    h = ph - STEP_H - 0.05
    for a in d['around']:
        print(f"     loc={[round(x,5) for x in a['location']]} dim={[round(x,5) for x in a['dimensions']]} mir={a.get('mirror_axis')}")
    print(f"     pred h={h:.5f} pw={pw:.5f} pdep={pdep:.5f} sw={sw:.5f}")
    break

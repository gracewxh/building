"""台明 around / side_brick 全量验证。"""
import json, glob
from collections import Counter

STEP_H = 0.16
GB = 0.05
FIRST_LENGTH = 0.3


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
                return list(r[0]), list(r[1])
    return None


def stone_width(b):
    sw = b['platform_extend'] - b['pillar_diameter']
    if sw < 0:
        sw = 0
    return min(sw, 2.4 * 6 * b['DK'])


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
            rows.append((doc['template'], inst, b, nxny[0], nxny[1], rec['ret']))
    return rows


rows = load()

print("=== around 验证 ===")
errs = []
for name, inst, b, nx, ny, ret in rows:
    pe, ph, dk = b['platform_extend'], b['platform_height'], b['DK']
    xt, yt = nx[-1] - nx[0], ny[-1] - ny[0]
    sw = stone_width(b)
    pw, pdep = 2 * pe + xt, 2 * pe + yt
    h = ph - STEP_H - GB
    if h <= 0 or sw == 0:
        continue
    ars = [x for x in ret if x['type'] == 'around']
    if len(ars) != 2:
        print(f'  !! around 数 {len(ars)}: {name}/{inst}')
        continue
    # 前后檐
    pred1_loc = [0, pdep / 2 - STEP_H / 2, ph - STEP_H - h / 2]
    pred1_dim = [pw - 2 * sw, STEP_H, h]
    # 两山
    brickLength = pdep - 2 * sw
    pred2_loc = [pw / 2 - STEP_H / 2, 0, ph - STEP_H - h / 2]
    pred2_dim = [STEP_H, brickLength, h]
    g1, g2 = ars[0], ars[1]
    for got, ploc, pdim in [(g1, pred1_loc, pred1_dim), (g2, pred2_loc, pred2_dim)]:
        de = max(abs(got['dimensions'][i] - pdim[i]) for i in range(3))
        dl = max(abs(got['location'][i] - ploc[i]) for i in range(3))
        errs.append((max(de, dl), name, inst, de, dl, got['type'], got['location'], got['dimensions'], ploc, pdim))
errs.sort(reverse=True)
for e in errs[:8]:
    print(f"  {e[1]}/{e[2]:14s} max={e[0]:.6f} ddim={e[3]:.6f} dloc={e[4]:.6f}")
    print(f"     got loc={[round(x,5) for x in e[6]]} dim={[round(x,5) for x in e[7]]}")
    print(f"    pred loc={[round(x,5) for x in e[8]]} dim={[round(x,5) for x in e[9]]}")
print(f"  around 通过: {sum(1 for e in errs if e[0]<=1e-5)}/{len(errs)}")

print("\n=== side_brick 验证 ===")
errs2 = []
nsb = 0
for name, inst, b, nx, ny, ret in rows:
    pe, ph, dk = b['platform_extend'], b['platform_height'], b['DK']
    xt, yt = nx[-1] - nx[0], ny[-1] - ny[0]
    sw = stone_width(b)
    pw, pdep = 2 * pe + xt, 2 * pe + yt
    sbs = [x for x in ret if x['type'] == 'side_brick']
    if not sbs:
        continue
    # 复刻 net_x 修改
    xs = list(nx)
    first_room = xs[1] - xs[0]
    xs.insert(0, xs[0] - pe)
    xs.append(xs[-1] + pe)
    xs[1] = xs[0] + (first_room + pe) * FIRST_LENGTH
    xs[-2] = xs[-1] - (first_room + pe) * FIRST_LENGTH
    ys = list(ny)
    ys[0] = -pdep / 2 + sw
    ys[-1] = pdep / 2 - sw
    # 预测
    preds = []
    for n in range(len(xs) - 1):
        preds.append(([ (xs[n+1]+xs[n])/2, pdep/2-sw/2, ph-STEP_H/2 ],
                      [xs[n+1]-xs[n], sw, STEP_H], [False, True, False]))
    for n in range(len(ys) - 1):
        preds.append(([pw/2-sw/2, (ys[n+1]+ys[n])/2, ph-STEP_H/2],
                      [sw, ys[n+1]-ys[n], STEP_H], [True, False, False]))
    if len(sbs) != len(preds):
        print(f'  !! 件数不符 {name}/{inst}: got {len(sbs)} pred {len(preds)}')
        continue
    for got, (ploc, pdim, pmir) in zip(sbs, preds):
        de = max(abs(got['dimensions'][i] - pdim[i]) for i in range(3))
        dl = max(abs(got['location'][i] - ploc[i]) for i in range(3))
        dmir = sum(1 for i in range(3) if bool(got.get('mirror_axis', [False]*3)[i]) != pmir[i])
        nsb += 1
        errs2.append((max(de, dl), dmir, name, inst, de, dl, got['location'], got['dimensions'], ploc, pdim))
errs2.sort(reverse=True)
for e in errs2[:8]:
    print(f"  {e[2]}/{e[3]:14s} max={e[0]:.6f} dmir={e[1]} ddim={e[4]:.6f} dloc={e[5]:.6f}")
    print(f"     got loc={[round(x,5) for x in e[6]]} dim={[round(x,5) for x in e[7]]}")
    print(f"    pred loc={[round(x,5) for x in e[8]]} dim={[round(x,5) for x in e[9]]}")
print(f"  side_brick 通过: {sum(1 for e in errs2 if e[0]<=1e-5 and e[1]==0)}/{nsb}")

"""柱 getPillarData 反推探针：柱位 = 柱网 net[x]/net[y]，柱高分档按 getPillarHeight。"""
import json, glob
from collections import defaultdict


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


# juzhe=3 归一化系数表（docs/purlin）
JUZHE3_NORM = {1:[60], 2:[24,36], 3:[14,20,26], 4:[10,13,16,21],
               5:[8,9.5,11,13.5,18], 6:[6.8,7.55,8.3,9.55,11.8,16]}
ROOF_JUANPENG = {6, 7, 8}

# const.py
PINGBANFANG_H = 2
BOARD_JINHENG_H = 4
BOARD_YANHENG_H = 4.8
BALCONY_FANG_H = 5
LIFT = {0: [0.5, 0.7, 0.8, 0.9], 1: [0.5, 1.0, 1.5, 2.0], 2: [0.5, 0.65, 0.75, 0.9]}
# roof_style: 2坡(悬山/卷棚) vs 4坡(庑殿/歇山/盝顶/平坐)
ROOF_2 = {3, 4, 6, 7}   # XUANSHAN, YINGSHAN, XUANSHAN_JUANPENG, YINGSHAN_JUANPENG
ROOF_4 = {1, 2, 5, 8, 9}  # WUDIAN, XIESHAN, LUDING, XIESHAN_JUANPENG, BALCONY


def lift0_of(b, nx, ny):
    """juzhe=3 时 lift_ratio[0] 由 roof_height 反解（复刻 getLiftRatio/stepSpans）。"""
    jz = b['juzhe']
    if jz != 3:
        return LIFT.get(jz, LIFT[0])[0]
    rs = int(b['roof_style'])
    dk = b['DK']
    halfY = (ny[-1] - ny[0]) / 2
    if rs == 5:
        return b['roof_height'] / halfY
    n = max(1, int(b['rafter_count']) // 2)
    norm = JUZHE3_NORM.get(min(n, 6), JUZHE3_NORM[6])
    # stepSpans 第一段
    if rs in ROOF_JUANPENG:
        s0 = (halfY - 6 * dk) / n
    elif b.get('use_hallway') and n > 1:
        s0 = abs(ny[1] - ny[0])
    else:
        s0 = halfY / n
    return (norm[0] / 60) * (b['roof_height'] / s0)


def pillar_height(b, x, y, nx, ny, lift0):
    dk = b['DK']
    ph = b['pillar_height']
    rs = int(b['roof_style'])
    xr, yr = b['x_rooms'], b['y_rooms']
    # 1、斗拱增高
    need_dg = False
    if rs in ROOF_2:
        if y not in (0, yr):
            need_dg = True
    if rs in ROOF_4:
        if x not in (0, xr) and y not in (0, yr):
            need_dg = True
    if need_dg and b.get('use_dg'):
        ph += b['dg_height']
        if b.get('use_pingbanfang'):
            ph += PINGBANFANG_H * dk
        if b.get('dg_withbeam'):
            if rs == 9:
                ph -= BALCONY_FANG_H * dk
            else:
                ph -= BOARD_JINHENG_H * dk
        else:
            ph += b['dg_extend'] * lift0
            ph -= BOARD_YANHENG_H * dk
    # 2、廊步举架
    need_resize = False
    if yr >= 3 and b.get('use_hallway'):
        if rs in ROOF_2:
            if y not in (0, yr):
                need_resize = True
        if rs in ROOF_4:
            if x not in (0, xr) and y not in (0, yr):
                need_resize = True
    if need_resize:
        rafter_span = abs(ny[1] - ny[0])
        if b.get('use_dg'):
            rafter_span += b['dg_extend']
        ph += rafter_span * lift0
        if not b.get('use_dg'):
            ph += (BOARD_YANHENG_H - BOARD_JINHENG_H) * dk
    return ph


def analyze():
    rows = []
    loc_err = 0
    h_err = 0
    total = 0
    for f in sorted(glob.glob('docs/data/golden2/samples/*.json')):
        doc = json.load(open(f, encoding='utf-8'))
        c = doc['calls'].get('dataPillar.getPillarData')
        if not c:
            continue
        for rec in c['records']:
            inst = inst_of(rec)
            b = doc.get('buildings', {}).get(inst, {}).get('bdata') or doc['bdata']
            nxny = net_of(doc, inst)
            if not nxny:
                print(f"  !! 无 net: {doc['template']}/{inst}")
                continue
            nx, ny = nxny
            lift0 = lift0_of(b, nx, ny)
            insert = b.get('pillar_insert', 0.0) or 0.0
            for it in rec['ret']:
                if it['type'] != 'pillar':
                    continue
                total += 1
                x, y = map(int, it['pillarID'].split('/'))
                loc = it['location']
                want = [nx[x], ny[y], insert]
                if any(abs(loc[i] - want[i]) > 1e-5 for i in range(3)):
                    loc_err += 1
                    if loc_err <= 5:
                        print(f"  LOC-ERR {doc['template']}/{inst} {it['pillarID']}: got {[round(v,4) for v in loc]} want {[round(v,4) for v in want]}")
                pred = pillar_height(b, x, y, nx, ny, lift0) - insert
                gh = it['pillarHeight']
                if abs(pred - gh) > 1e-4:
                    h_err += 1
                    if h_err <= 25:
                        print(f"  H-ERR {doc['template']}/{inst} {it['pillarID']}: got {gh:.5f} pred {pred:.5f} diff {(pred-gh)/b['DK']:+.3f}DK (rs={b['roof_style']} dg={b.get('use_dg')} hall={b.get('use_hallway')} xr={b['x_rooms']} yr={b['y_rooms']})")
    print(f"\n总柱数={total} 柱位错={loc_err} 柱高错={h_err} (命中 {total-h_err}/{total})")


if __name__ == '__main__':
    analyze()

"""台明 getTaimingData 反推探针：按实例 stack 配对 bdata 与 getFloorData。"""
import json, glob
from collections import Counter


def inst_of(rec):
    s = (rec.get('stack') or [''])[0]
    return s.split('#')[-1] if '#' in s else s


def net_of(doc, inst):
    """该实例的 getFloorData 第一条记录的 net_x/net_y"""
    gf = doc['calls'].get('dataBuilding.getFloorData')
    if not gf:
        return None
    for rec in gf['records']:
        if inst_of(rec) == inst or any(inst in str(x) for x in (rec.get('stack') or [])):
            r = rec['ret']
            if isinstance(r, list) and len(r) == 2 and isinstance(r[0], list):
                return r[0], r[1]
    return None


STEP_H = 0.16
GROUND_BORDER = 0.2  # 待验证


def analyze():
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
                print(f"  !! 无 net: {doc['template']}/{inst}")
                continue
            nx, ny = nxny
            ret = rec['ret']
            d = {}
            for x in ret:
                d.setdefault(x['type'], []).append(x)
            rows.append((doc['template'], inst, b, nx, ny, d, ret))

    print(f"总实例记录: {len(rows)}")

    # 1. floor 尺寸: pWidth - 2*stoneWidth
    def stone_width(b):
        sw = b['platform_extend'] - b['pillar_diameter']
        if sw < 0:
            sw = 0
        sw_max = 2.4 * 6 * b['DK']  # PLATFORM_EXTEND*PILLAR_D_EAVE*dk
        if sw > sw_max:
            sw = sw_max
        return sw

    print("\n=== 1. floor 尺寸/位置 ===")
    errs = []
    for name, inst, b, nx, ny, d, ret in rows:
        fl = d['floor'][0]
        ph = b['platform_height']
        pe = b['platform_extend']
        xt = nx[-1] - nx[0]
        yt = ny[-1] - ny[0]
        sw = stone_width(b)
        pWidth = 2 * pe + xt
        pDepth = 2 * pe + yt
        pred_dim = [pWidth - 2 * sw, pDepth - 2 * sw, STEP_H]
        pred_loc = [0, 0, ph - STEP_H / 2]
        gd = fl['dimensions']
        gl = fl['location']
        dd = [gd[i] - pred_dim[i] for i in range(3)]
        dl = [gl[i] - pred_loc[i] for i in range(3)]
        errs.append((max(abs(x) for x in dd + dl), name, inst, dd, dl))
    errs.sort(reverse=True)
    for e in errs[:8]:
        print(f"  {e[1]}/{e[2]:16s} maxerr={e[0]:.6f} ddim={[round(x,6) for x in e[3]]} dloc={[round(x,6) for x in e[4]]}")
    print(f"  floor 通过(≤1e-5): {sum(1 for e in errs if e[0] <= 1e-5)}/{len(errs)}")

    # 2. earth 尺寸/位置
    print("\n=== 2. earth 尺寸/位置 ===")
    errs = []
    for name, inst, b, nx, ny, d, ret in rows:
        if 'earth' not in d:
            continue
        ea = d['earth'][0]
        ph = b['platform_height']
        pe = b['platform_extend']
        xt = nx[-1] - nx[0]
        yt = ny[-1] - ny[0]
        sw0 = pe - b['pillar_diameter']  # 注意源码 stoneWidth 未 clamp!
        width = xt + 2 * b['pillar_diameter'] + 2 * sw0 - 2 * STEP_H - 0.02
        depth = yt + 2 * b['pillar_diameter'] + 2 * sw0 - 2 * STEP_H - 0.02
        # 源码 height = pHeight - STEP_HEIGHT - GROUND_BORDER - 0.02, z = GB + h/2 + 0.01
        for GB in [0.2, 0.25, 0.3]:
            h = ph - STEP_H - GB - 0.02
            z = GB + h / 2 + 0.01
            if abs(ea['location'][2] - z) < 1e-6:
                break
        pred_dim = [width, depth, h]
        pred_loc = [0, 0, z]
        gd, gl = ea['dimensions'], ea['location']
        dd = [gd[i] - pred_dim[i] for i in range(3)]
        dl = [gl[i] - pred_loc[i] for i in range(3)]
        errs.append((max(abs(x) for x in dd + dl), name, inst, GB, dd, dl))
    errs.sort(reverse=True)
    for e in errs[:8]:
        print(f"  {e[1]}/{e[2]:16s} GB={e[3]} maxerr={e[0]:.6f} ddim={[round(x,6) for x in e[4]]} dloc={[round(x,6) for x in e[5]]}")
    print(f"  earth 通过: {sum(1 for e in errs if e[0] <= 1e-5)}/{len(errs)}")
    print("  GB 分布:", Counter(e[3] for e in errs))


if __name__ == '__main__':
    analyze()

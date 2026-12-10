#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Q51 源码对撞：把 `ACA-Builder-main` 的翼角椽根数算法与 `.pyd` 实测逐组比对。

源码 `buildRoof.py::__buildCornerRafter`：
    yanExtend  = purlin_pos[0].x - purlin_pos[1].x   # 檐步架
    yanExtend += 14*DK                               # 檐椽平出
    if use_flyrafter: yanExtend += 7*DK              # 飞椽平出
    rafter_gap = __getRafterGap(purlin_pos[1].x)
    crCount    = round(yanExtend / rafter_gap)，偶数 +1

源码 `__getRafterGap(W)`：W' = W-1.5DK; gap = W' / floor(W'/(3DK))
pyd（golden2 实测）：      gap = W / floor(W/(3DK))

本脚本输出三张表：
  A. 椽当公式 A/B 对撞（`_getRafterGap` 记录）
  B. 源码原式对 41 组的命中（应为 7/41）
  C. 换用「檐出 = 檐步架 + 15DK、gap 取正心桁」后的命中

用法：python scripts/analyze/q51_src.py
"""
import glob
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SAMPLES = os.path.join(ROOT, 'docs', 'data', 'golden2', 'samples')


def load_refs(d):
    refs = {}
    for fn, c in d['calls'].items():
        for r in c['records']:
            refs.setdefault(r.get('ret_ref'), (r['seq'], fn, r['ret']))
    return refs


def gap_pyd(W, dk):
    """pyd 版：不扣椽径"""
    k = math.floor(W / (3 * dk))
    return W / k if k else 3 * dk


def gap_src(W, dk):
    """源码版：先扣一个椽径"""
    w = W - 1.5 * dk
    k = math.floor(w / (3 * dk))
    return w / k if k else 3 * dk


def odd(v):
    v = int(v)
    return v + 1 if v % 2 == 0 else v


def table_a():
    print('=' * 78)
    print('A. 椽当公式对撞（dataRafter._getRafterGap 记录，去重后逐组）')
    ok_a = ok_b = 0
    seen = {}
    for p in sorted(glob.glob(os.path.join(SAMPLES, '*.json'))):
        d = json.load(open(p, encoding='utf-8'))
        bmap = {b.get('aca_id'): b.get('bdata', {}) for b in (d.get('buildings') or {}).values()}
        for r in d['calls'].get('dataRafter._getRafterGap', {}).get('records', []):
            a = r.get('args') or []
            if len(a) < 2:
                continue
            dk = bmap.get(a[0].get('__acaData__'), {}).get('DK')
            if not dk:
                continue
            seen.setdefault((round(a[1], 6), round(r['ret'], 6)), dk)
    for (W, g), dk in seen.items():
        # 容差 1e-6：float32 二次舍入会让 floor 在整倍数处跳档，跳档本身也是 pyd 的行为
        ok_a += abs(gap_pyd(W, dk) - g) < 1e-6
        ok_b += abs(gap_src(W, dk) - g) < 1e-6
    tot = len(seen)
    print(f'  去重 {tot} 组：A(pyd) {ok_a} 命中 / B(源码) {ok_b} 命中')
    print()


def collect_groups():
    rows = []
    for p in sorted(glob.glob(os.path.join(SAMPLES, '*.json'))):
        d = json.load(open(p, encoding='utf-8'))
        refs = load_refs(d)
        bmap = {b.get('aca_id'): b.get('bdata', {}) for b in (d.get('buildings') or {}).values()}
        for r in d['calls'].get('dataRafterCorner.getCornerRafterData', {}).get('records', []):
            a = r.get('args') or []
            if not a:
                continue
            bd = bmap.get(a[0].get('__acaData__'), {})
            got = refs.get((a[1] or {}).get('__ref__'))
            if not got or not bd.get('DK'):
                continue
            n = len([x for x in r['ret'] if x.get('type') == 'corner_rafter'])
            if n == 0:
                continue
            rows.append(dict(name=os.path.basename(p)[:-5], n=n, dk=bd['DK'],
                             pp=got[2], fly=bool(bd.get('use_flyrafter'))))
    return rows


def table_b(rows):
    print('=' * 78)
    print('B. 源码原式（檐步架 + 14DK + 7DK，gap 取源码式）')
    ok = 0
    miss = []
    for r in rows:
        dk, pp = r['dk'], r['pp']
        A = pp[1][0] - pp[2][0] + (21 if r['fly'] else 14) * dk
        v = A / gap_src(pp[2][0], dk)
        pr = odd(round(v))
        if pr == r['n']:
            ok += 1
        else:
            miss.append(f"{r['name']}#{r['n']}->{pr}")
    print(f'  命中 {ok}/{len(rows)}')
    print(f'  残差 {len(miss)} 组：' + '; '.join(miss[:8]) + (' …' if len(miss) > 8 else ''))
    print()


def table_c(rows):
    print('=' * 78)
    print('C. 修正式：A = 檐步架 + 15DK，gap 取正心桁（pyd 版）')
    ok = 0
    miss = []
    for r in rows:
        dk, pp = r['dk'], r['pp']
        # 檐步架沿进深方向：正心桁 - 下金桁。檐口沿 X 时取 Δy，沿 Y 时取 Δx。
        dx = abs(pp[1][0] - pp[2][0])
        dy = abs(pp[1][1] - pp[2][1])
        usey = dy > dx          # tie 取 X（平行式抱厦即此情形）
        span = dy if usey else dx
        wx = pp[1][0] if not usey else pp[1][1]
        A = span + 15 * dk
        v = A / gap_pyd(wx, dk)
        pr = odd(round(v))
        if pr == r['n']:
            ok += 1
        else:
            miss.append(f"{r['name']}#{r['n']}->{pr}({v:.2f})")
    print(f'  命中 {ok}/{len(rows)}')
    for m in miss:
        print('    MISS ' + m)


def main():
    table_a()
    rows = collect_groups()
    table_b(rows)
    table_c(rows)
    print()


if __name__ == '__main__':
    main()

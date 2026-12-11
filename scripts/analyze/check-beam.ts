/**
 * 梁架第一层（beam.ts）自检
 *
 * 没有黄金库可比（源码里梁是 `__drawBeam` 现造的 bmesh，不是数据函数），
 * 所以这里钉死「几何关系」与「支数」两类硬指标：
 *
 *  1. **梁头上皮 = 桁中心**：`item.z` 必须等于 挑檐桁 / 正心桁 的 z（逐档）
 *  2. **梁头端落在柱心**：挑尖梁的 (x,y) 与柱头科 placement 一一对应，1:1
 *  3. **廊间 / 通檐长度**：廊间 tail = 廊步 − PD/4；通檐 tail = y_total/2
 *  4. **断面合法**：8 个点、面积 > 0、无自交、梁身比梁头高 offset、
 *     肩的水平投影 = 1.5 桁径
 *  5. **穿插枋**：只在有廊的那几面；两端柱位都被占用；截面 4DK×3.2DK；
 *     中心标高 = 柱顶 − 6DK（相对 roofOrigin 反算）
 *  6. **通檐大梁对拼**：无斗栱 + 无廊时一根到底，长度 = 2(halfY + 4DK)
 *
 * 用法：npx tsx scripts/analyze/check-beam.ts
 */
import {
  beamProfile,
  BOARD_YANHENG_H_DK,
  BEAM_DEPTH_PD,
  BEAM_HEIGHT_PD,
  CCFANG_H_DK,
  CCFANG_Y_DK,
  EFANG_LARGE_H_DK,
  getBeamData,
  HENG_COMMON_D_DK,
  netXList,
  netYList,
  normalizeBData,
  roofOrigin,
  type BeamItem,
} from '../../src/core/spec/index'

let fail = 0
const ok = (cond: boolean, msg: string) => {
  if (!cond) fail++
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`)
}

/** 多边形面积（有符号） */
function area(pts: [number, number][]) {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % pts.length]
    a += x1 * y2 - x2 * y1
  }
  return a / 2
}

/** 线段相交（不含共端点） */
function segCross(a: [number, number], b: [number, number], c: [number, number], d: [number, number]) {
  const s = (p: [number, number], q: [number, number], r: [number, number]) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  const d1 = s(a, b, c)
  const d2 = s(a, b, d)
  const d3 = s(c, d, a)
  const d4 = s(c, d, b)
  return d1 * d2 < -1e-12 && d3 * d4 < -1e-12
}

const base = {
  x_rooms: 5,
  y_rooms: 3,
  use_dg: true,
  use_pingbanfang: true,
  dg_style: 2,
  hallway_side: 'all' as const,
  pillar_net: 'auto',
}

const B = (o: Record<string, unknown> = {}) => normalizeBData({ ...base, ...o })

// ── 1. 梁头上皮 = 桁中心 ───────────────────────────────────────────────
console.log('=== 1. 梁头上皮 vs 桁中心 ===')
{
  const b = B()
  const d = getBeamData(b)
  const dk = b.DK
  const zTiao = 2 * dk // 挑檐桁中心（相对 roofOrigin）
  const tj = d.beams.filter((i) => i.kind === 'taojian')
  ok(tj.length > 0, `柱头科挑尖梁 ${tj.length} 根`)
  ok(
    tj.every((i) => Math.abs(i.z - zTiao) < 1e-12),
    `挑尖梁梁头上皮 = 挑檐桁中心 ${zTiao.toFixed(4)} m（全部 ${tj.length} 根）`,
  )
}

// ── 2. 挑尖梁与柱头科 1:1 ──────────────────────────────────────────────
console.log('=== 2. 挑尖梁 ↔ 柱头科 ===')
{
  const { getDougongLayout } = await import('../../src/core/spec/index')
  for (const roof_style of [3, 2, 1]) {
    const b = B({ x_rooms: 5, roof_style, hallway_side: roof_style === 3 ? 'front_back' : 'all' })
    const dg = getDougongLayout(b).items.filter((i) => i.kind === 'pillar')
    const tj = getBeamData(b).beams.filter((i) => i.kind === 'taojian')
    ok(dg.length === tj.length, `roof${roof_style}: 柱头科 ${dg.length} 朵 ↔ 挑尖梁 ${tj.length} 根`)
    const miss = dg.filter(
      (p) => !tj.some((t) => Math.abs(t.x - p.x) < 1e-9 && Math.abs(t.y - p.y) < 1e-9),
    )
    ok(miss.length === 0, `roof${roof_style}: 每朵柱头科都有梁头落在其柱心（缺 ${miss.length}）`)
  }
}

// ── 3. 廊间 / 通檐长度 ─────────────────────────────────────────────────
console.log('=== 3. 挑尖梁长度 ===')
{
  const b = B({ hallway_side: 'all' })
  const ny = netYList(b)
  const pd = b.pillar_diameter
  const want = Math.abs(ny[1] - ny[0]) - pd / 4
  const tj = getBeamData(b).beams.filter((i) => i.kind === 'taojian' && i.rz === 0)
  ok(
    tj.every((i) => Math.abs(i.tail - want) < 1e-12),
    `廊间 tail = |netY[1]−netY[0]| − PD/4 = ${want.toFixed(4)} m（${tj.length} 根）`,
  )

  const b2 = B({ hallway_side: 'none' })
  const ny2 = netYList(b2)
  const yTotal = Math.abs(ny2[ny2.length - 1] - ny2[0])
  const tj2 = getBeamData(b2).beams.filter((i) => i.kind === 'taojian')
  ok(
    tj2.every((i) => Math.abs(i.tail - yTotal / 2) < 1e-12),
    `通檐 tail = y_total/2 = ${(yTotal / 2).toFixed(4)} m（${tj2.length} 根）`,
  )
  // 前后两支梁尾应在中线相接（不重叠、不留缝）
  const ys = tj2.map((i) => (i.rz === 0 ? i.y + i.tail : i.y - i.tail))
  const joined = ys.every((v) => Math.abs(Math.abs(v) - 0) < 1e-9)
  ok(joined, `通檐两支梁尾都落在 y=0（${[...new Set(ys.map((v) => v.toFixed(6)))].join(' / ')}）`)
}

// ── 4. 断面合法性 ──────────────────────────────────────────────────────
console.log('=== 4. 断面轮廓 ===')
{
  const b = B()
  const dk = b.DK
  const pd = b.pillar_diameter
  const items = getBeamData(b).beams
  let bad = 0
  let selfCross = 0
  for (const it of items) {
    const pts = beamProfile(it)
    if (pts.length !== 8) bad++
    const a = area(pts)
    if (!(a > 0)) bad++ // 逆时针（源码 p1..p8 的顺序）面积为正
    const n = pts.length
    for (let i = 0; i < n; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue
        if (segCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) selfCross++
      }
    }
  }
  ok(bad === 0, `全部 ${items.length} 根梁断面均为 8 点、逆时针、面积 > 0`)
  ok(selfCross === 0, `无自交（检查了 ${items.length} 根 × 28 对边）`)

  const it = items[0]
  ok(
    Math.abs(it.height - BEAM_HEIGHT_PD * pd) < 1e-12 && Math.abs(it.width - BEAM_DEPTH_PD * pd) < 1e-12,
    `梁 1.4PD × 1.1PD = ${(BEAM_HEIGHT_PD * pd).toFixed(3)} × ${(BEAM_DEPTH_PD * pd).toFixed(3)} m`,
  )
  ok(
    Math.abs(it.drop - (HENG_COMMON_D_DK * dk) / 2 - BOARD_YANHENG_H_DK * dk) < 1e-12,
    `梁头高 = 桁半径 + 檐桁垫板 = ${it.drop.toFixed(4)} m`,
  )
  ok(
    Math.abs(it.offset - (it.height - BOARD_YANHENG_H_DK * dk - (HENG_COMMON_D_DK * dk) / 2)) < 1e-12,
    `梁身肩高 offset = 梁高 − 垫板 − 桁半径 = ${it.offset.toFixed(4)} m`,
  )
  ok(
    Math.abs(it.shoulder - 1.5 * HENG_COMMON_D_DK * dk) < 1e-12,
    `45° 肩水平投影 = 1.5 桁径 = ${it.shoulder.toFixed(4)} m`,
  )
  // 断面几何自洽：梁头顶 z=0，梁身顶 z=offset，底 −drop
  const pts = beamProfile(it)
  const zs = pts.map((p) => p[1])
  ok(Math.max(...zs) === it.offset && Math.min(...zs) === -it.drop, `断面 z ∈ [−drop, offset] = [${(-it.drop).toFixed(3)}, ${it.offset.toFixed(3)}]`)
}

// ── 5. 穿插枋 ──────────────────────────────────────────────────────────
console.log('=== 5. 穿插枋 ===')
{
  const b = B({ hallway_side: 'all', x_rooms: 5, y_rooms: 3 })
  const d = getBeamData(b)
  const dk = b.DK
  const ny = netYList(b)
  const nx = netXList(b)
  // 前后檐各 (x_rooms−1) 根，两山各 (y_rooms−1) 根
  const front = d.ties.filter((t) => t.id.startsWith('ccfang.front'))
  const back = d.ties.filter((t) => t.id.startsWith('ccfang.back'))
  const east = d.ties.filter((t) => t.id.startsWith('ccfang.east'))
  const west = d.ties.filter((t) => t.id.startsWith('ccfang.west'))
  ok(front.length === nx.length - 2, `周围廊 front 穿插枋 ${front.length} 根（= 间数 − 2）`)
  ok(back.length === nx.length - 2, `周围廊 back ${back.length} 根`)
  ok(east.length === ny.length - 2 && west.length === ny.length - 2, `两山 east/west 各 ${east.length} 根`)

  const zWant = -(roofOrigin(b) - b.platform_height - b.pillar_height) - EFANG_LARGE_H_DK * dk
  ok(d.ties.every((t) => Math.abs(t.z - zWant) < 1e-12), `中心标高 = 柱顶 − 6DK = ${zWant.toFixed(4)} m（相对 origin）`)
  ok(
    d.ties.every((t) => Math.abs(t.w - CCFANG_Y_DK * dk) < 1e-12 && Math.abs(t.h - CCFANG_H_DK * dk) < 1e-12),
    `截面 = 3.2DK × 4DK = ${(CCFANG_Y_DK * dk).toFixed(3)} × ${(CCFANG_H_DK * dk).toFixed(3)} m`,
  )
  // 前后檐枋两端必须是一对相邻进深线
  ok(
    d.ties.filter((t) => t.id.startsWith('ccfang.front')).every((t) => Math.abs(Math.abs(t.y0 - t.y1) - Math.abs(ny[1] - ny[0])) < 1e-9),
    `front 两端跨距 = 廊步 ${Math.abs(ny[1] - ny[0]).toFixed(3)} m`,
  )

  // 只有前廊：两山与后檐都不做
  const bf = B({ hallway_side: 'front' })
  const df = getBeamData(bf)
  const badSide = df.ties.filter((t) => !t.id.startsWith('ccfang.front'))
  ok(badSide.length === 0, `只前廊时两侧/后檐都不做（实际多余 ${badSide.length} 根）`)

  // 无廊：一根不做
  ok(getBeamData(B({ hallway_side: 'none' })).ties.length === 0, '无廊时穿插枋 0 根')
}

// ── 6. 无斗栱：抱头梁 / 通檐大梁 ────────────────────────────────────────
console.log('=== 6. 无斗栱分支 ===')
{
  const b = B({ use_dg: false, use_pingbanfang: false, hallway_side: 'front_back' })
  const d = getBeamData(b)
  const bt = d.beams.filter((i) => i.kind === 'baotou')
  ok(bt.length > 0 && d.beams.every((i) => i.kind === 'baotou'), `无斗栱 + 前后廊 → 抱头梁 ${bt.length} 根`)
  const ny = netYList(b)
  const want = Math.abs(ny[1] - ny[0]) - b.pillar_diameter / 4
  ok(bt.every((i) => Math.abs(i.tail - want) < 1e-12), `抱头梁 tail = 廊步 − PD/4 = ${want.toFixed(4)} m`)
  ok(bt.every((i) => Math.abs(i.z - 2 * b.DK) < 1e-12), `抱头梁梁顶 = 正心桁中心 ${(2 * b.DK).toFixed(4)} m`)

  const b2 = B({ use_dg: false, use_pingbanfang: false, hallway_side: 'none' })
  const d2 = getBeamData(b2)
  const dl = d2.beams.filter((i) => i.kind === 'daliang')
  const ny2 = netYList(b2)
  const halfY = Math.abs(ny2[0])
  ok(dl.length > 0, `无斗栱 + 无廊 → 通檐大梁 ${dl.length} 根`)
  ok(
    dl.every((i) => Math.abs(i.head - (halfY + HENG_COMMON_D_DK * b2.DK)) < 1e-12 && i.head === i.tail),
    `大梁两端对称，每端 = halfY + 4DK = ${(halfY + HENG_COMMON_D_DK * b2.DK).toFixed(4)} m`,
  )
}

// ── 7. 组合 / 极端参数不炸 ─────────────────────────────────────────────
console.log('=== 7. 边界 ===')
{
  const cases: Array<[string, Record<string, unknown>]> = [
    ['3 间 3 进深', { x_rooms: 3, y_rooms: 3 }],
    ['9 间 5 进深', { x_rooms: 9, y_rooms: 5 }],
    ['一斗三升（无出跳）', { dg_style: 0 }],
    ['单翘重昂', { dg_style: 4 }],
    ['井亭（进深 1）', { y_rooms: 1 }],
    ['无平板枋', { use_pingbanfang: false }],
  ]
  for (const [name, o] of cases) {
    const d = getBeamData(B(o))
    const finite = d.beams.concat(d.ties as never[]).every((i) =>
      Object.values(i).every((v) => typeof v !== 'number' || Number.isFinite(v)),
    )
    ok(finite, `${name}: ${d.beams.length} 梁 + ${d.ties.length} 枋，数值全部有限`)
  }
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)

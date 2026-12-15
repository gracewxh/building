/**
 * 歇山「步架基数 × 收山」瓦面裁剪界线自检（docs/71）
 * --------------------------------------------------------------------------
 * 收山小于檐步架时，檩位在收山线处退回外侧（purlin.sideX），两山瓦面剖面
 * 在第一架檩截断，求交戗脊末点比山花/博脊线靠内。此前 hipBoundary 把这个
 * 靠内的 x 常量钳到近脊整段，前坡瓦被裁掉一条，露出望板。
 *
 * 本脚本扫 rc=4..14、收山 0..限值，以及全部含歇山的预设，断言：
 *   1. 有博脊时一定能取到山花线 gableX > 0；
 *   2. xieshanClipCurve 只在求交末点**够不到**山花线时外推，末点 y 不变；
 *   3. 吸附后 hipBoundary 在 |y| ≤ 末点 y 的区段给出 ≥ gableX 的界线，
 *      即前坡瓦可以一直铺到山花线，不再有缺口。
 *
 * 用法：npx tsx scripts/analyze/check-xieshan-clip.ts
 */
import assert from 'node:assert/strict'
import { COMBO_PRESETS } from '../../src/core/spec/combo'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData } from '../../src/core/spec/rafter'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { buildTileMesh } from '../../src/core/spec/tile-array'
import { getRidgeData } from '../../src/core/spec/ridge'
import { hipBoundary, xieshanClipCurve } from '../../src/core/spec/surface'
import { cornerCurveFrom } from '../../src/scene/ridge-geo'
import type { BData } from '../../src/core/spec/bdata'

const dkFmt = (n: number) => n.toFixed(3)

function check(b: BData, tag: string): { gap: number; snapped: boolean } {
  const pu = getPurlinPos(b)
  const ra = getRafterData(b, pu)
  const rp = pu.slice(1)
  const dim = getTileDim(b)
  const grids = getGridData(b, ra, rp, dim)
  assert.equal(grids.length, 2, `${tag}: 歇山应出 X/Y 两张瓦面网`)
  const meshes = grids.map(buildTileMesh)
  const curve = cornerCurveFrom(meshes[0], meshes[1], b.DK, dim.tileHeight)
  assert.ok(curve.length >= 2, `${tag}: 戗脊求交曲线至少两点`)
  const ridge = getRidgeData(b, rp, pu, ra, dim)
  const side = ridge.find((r) => r.type === 'ridge_side')
  assert.ok(side && side.type === 'ridge_side' && side.curvePoints.length, `${tag}: 缺博脊，无法定位山花线`)
  const gableX = Math.min(...(side as { curvePoints: number[][] }).curvePoints.map((p) => Math.abs(p[0])))
  assert.ok(gableX > 0, `${tag}: 山花线 x 必须为正`)

  const end = curve[curve.length - 1]
  const gap = gableX - Math.abs(end[0])
  const snappedCurve = xieshanClipCurve(curve, gableX)
  assert.equal(snappedCurve.length, curve.length, `${tag}: 吸附不改变点数`)
  const k = snappedCurve.reduce((best, p, i) => (Math.abs(p[1]) < Math.abs(snappedCurve[best][1]) ? i : best), 0)
  assert.ok(Math.abs(snappedCurve[k][1] - end[1]) < 1e-9, `${tag}: 末点进深不能被改动`)
  if (gap > 1e-6) {
    assert.ok(Math.abs(Math.abs(snappedCurve[k][0]) - gableX) < 1e-9, `${tag}: 末点未吸附到山花线`)
  } else {
    assert.ok(Math.abs(snappedCurve[k][0] - end[0]) < 1e-9, `${tag}: 求交已够到山花线时不应回拉`)
  }
  for (let i = 0; i < curve.length; i++) {
    if (i === k) continue
    assert.deepEqual(snappedCurve[i], curve[i], `${tag}: 非末点不应变化 #${i}`)
  }
  const bnd = hipBoundary(snappedCurve)
  const yMin = Math.min(...snappedCurve.map((p) => Math.abs(p[1])))
  for (const y of [0, yMin * 0.25, yMin * 0.5, yMin]) {
    const v = bnd(y)
    assert.ok(v !== null && v >= Math.abs(snappedCurve[k][0]) - 1e-6, `${tag}: |y|=${dkFmt(y)} 处界线回退`)
  }
  return { gap, snapped: gap > 1e-6 }
}

let n = 0
let snapped = 0
for (const rc of [4, 6, 8, 10, 12, 14]) {
  for (const ss of [0, 0.2, 0.5, 0.8, 1.2, 2]) {
    const b = normalizeBData({ ...COMBO_PRESETS[0].instances[0].b } as Record<string, unknown>)
    const r = check({
      ...b,
      roof_style: 2,
      x_rooms: 5,
      x_1: 6.16,
      x_2: 5.28,
      x_3: 5.28,
      y_rooms: 3,
      y_1: 3.52,
      y_2: 3.52,
      y_3: 1.76,
      pillar_net: 'auto',
      rafter_count: rc,
      shoushan: ss,
      is_showTiles: true,
    } as BData, `rc=${rc}/ss=${ss}`)
    n++
    if (r.snapped) snapped++
  }
}
for (const preset of COMBO_PRESETS) {
  for (const [i, inst] of preset.instances.entries()) {
    const b = normalizeBData(inst.b as unknown as Record<string, unknown>)
    if ((b.roof_style !== 2 && b.roof_style !== 8) || !b.is_showTiles) continue
    const r = check(b, `${preset.id}#${i}`)
    n++
    if (r.snapped) snapped++
  }
}
console.log(`歇山瓦面裁剪自检：${n}/${n} 通过，${snapped} 组需要外推到山花线`)

/**
 * 布局层离线验证：`npm run layout:dump`
 * 不依赖 three.js，直接打印模数与斗科坐标，供肉眼核对清式比例。
 */
import { DEFAULT_PARAMS, computeModulus } from '../src/core/modulus.ts'
import { layoutDougong, columnSlots } from '../src/core/layout.ts'
import { compileRoof, eaveOutline } from '../src/core/roof.ts'

const params = { ...DEFAULT_PARAMS }
const m = computeModulus(params)
const roof = compileRoof(params, m)
const { placements, summary } = layoutDougong(params, m)
const cols = columnSlots(params, m)

const f = (v: number) => Number(v.toFixed(3))

console.log('================ 模数校验（斗口 = %s m）================', params.doukou)
console.log('柱径 PD            ', f(m.pd), 'm  =', 6, '斗口')
console.log('檐柱高             ', f(m.pillarH), 'm  =', Math.round(m.pillarH / m.dk), '斗口')
console.log('通面阔             ', f(m.totalX), 'm  =', Math.round(m.totalX / m.dk), '斗口')
console.log('通进深             ', f(m.totalZ), 'm  =', Math.round(m.totalZ / m.dk), '斗口')
console.log('台明高             ', f(m.platformH), 'm')
console.log('平板枋高           ', f(m.pingbanfangH), 'm')
console.log('斗科层高           ', f(m.dgH), 'm  =', Math.round(m.dgH / m.dk), '斗口')
console.log('檐出（椽+飞+瓦当）  ', f(m.eaveOut), 'm  =', Math.round(m.eaveOut / m.dk), '斗口')
console.log('檐口标高           ', f(m.eaveEdgeY), 'm')
console.log('脊标高             ', f(m.ridgeY), 'm')
console.log('屋面总高           ', f(m.ridgeY - m.eaveEdgeY), 'm')

console.log('\n---- 开间 ----')
console.table(
  m.bays.map((b) => ({
    开间: b.index + 1,
    中心X: f(b.center),
    净宽: f(b.width),
    斗科攒数: b.spans,
    平身科: b.spans - 2,
    攒当: f(b.spacing),
  })),
)

console.log('\n---- 檩位（自檐檁到脊檁，单侧）----')
console.table(
  m.purlins.map((p) => ({
    名称: p.name,
    步: p.step,
    z: f(p.z),
    上皮标高: f(p.y),
    举高: f(p.rise),
    步架: f(p.run),
  })),
)

console.log('\n---- 举架剖面控制点 (d, y) ----')
console.log(
  roof.pts.map((q) => `(${f(q.d)}, ${f(q.y)})`).join('  →  '),
)

console.log('\n---- 斗科统计 ----')
console.log(summary)
console.log('合计', placements.length, '攒；柱位', cols.length, '根')
console.log('\n---- 前 12 个斗科坐标 ----')
console.table(
  placements.slice(0, 12).map((q) => ({
    类型: q.meta.kind,
    面: q.meta.side,
    开间: q.meta.bay + 1,
    x: f(q.position[0]),
    y: f(q.position[1]),
    z: f(q.position[2]),
    转角: f(q.rotationY),
    scale: q.scale,
  })),
)

console.log('\n---- 檐口折线（前 6 点）----')
console.log(eaveOutline(params, m, 12).slice(0, 6).map((q) => q.map(f)))

console.log('\n---- 校验断言 ----')
const ok: [string, boolean][] = [
  ['斗科间距 = 11 斗口', Math.abs(summary.spacing - 11 * m.dk) < 1e-9],
  ['前檐柱头科数 = 开间数+1', summary.pillar >= m.bays.length + 1],
  ['四角有角科', p_ok(summary.corner, params.roofType)],
  ['脊高于檐口', m.ridgeY > m.eaveEdgeY],
  ['檩位逐步升高', m.purlins.every((p, i) => i === 0 || p.y > m.purlins[i - 1].y)],
]
for (const [name, pass] of ok) console.log(pass ? '  ✓' : '  ✗', name)

function p_ok(corner: number, roofType: string) {
  const hip = roofType === 'wudian' || roofType === 'xieshan' || roofType === 'luding'
  return hip ? corner === 4 : corner === 0
}

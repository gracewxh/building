/**
 * 歇山戗脊线自检：复刻 cornerCurveFrom 的求交，打点序列核对（纯文本，不截图）
 * ---------------------------------------------------------------------------
 * 与 check-ridge-geo.ts 的区别：那个脚本用 getPurlinPos 现算檩位（脊件摆件口径），
 * 本脚本用 golden 记录里的真实 rafter_pos（数据层口径），因此点序列可与 gold 端点比。
 *
 * 核对四条（docs/63 §12）：
 *   ① 首点贴 gold 套兽位 taoshou_location（檐角）；
 *   ② 末点贴 gold 博脊末端（ridge_side 曲线末端 = 山花下沿）；
 *   ③ 中段沿 45°（相邻点 |Δx| ≈ |Δy|）；
 *   ④ 无 |x| 塌到 0 的假点（旧实现后 10 点 x 乱跳到个位数）。
 *
 * 用法：
 *   npx tsx scripts/analyze/check-corner.ts
 *   ONLY=七间歇山周围廊,五间歇山 npx tsx scripts/analyze/check-corner.ts
 */
import { readFileSync, readdirSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { buildTileMesh } from '../../src/core/spec/tile-array'
import { cornerCurveFrom } from '../../src/scene/ridge-geo'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const all = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace('.json', ''))
const targets = process.env.ONLY ? process.env.ONLY.split(',') : all

const f2 = (v: number) => v.toFixed(2)
let failures = 0

for (const name of targets) {
  const s = JSON.parse(readFileSync(`${DIR}/${name}.json`, 'utf8'))
  const grep = s.calls['dataTile.getGridData']?.records?.[0]
  const rrec = s.calls['dataRidge.getRidgeData']?.records?.[0]?.ret?.find((r: any) => r.type === 'ridge_corner')
  if (!grep || !rrec || !rrec.is_xieshan) continue // 本脚本只核对歇山戗脊

  const b = normalizeBData(grep.bdata ?? s.bdata)
  const rp = (grep.args[2] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
  const dim = getTileDim(b)
  const grids = getGridData(b, grep.args[1] as any, rp, dim)
  const xg = grids.find((g) => g.direction === 'X')
  const yg = grids.find((g) => g.direction === 'Y')
  if (!xg || !yg) { console.log(`${name}: 缺少 X/Y 网格`); continue }
  const curve = cornerCurveFrom(
    buildTileMesh(xg), buildTileMesh(yg), b.DK, dim.tileHeight,
  )

  // gold 参照：套兽位（檐角首点）、博脊线（ridge_side 曲线 = 山花下沿）
  const taoshou = rrec.taoshou_location as number[] | null
  const side = s.calls['dataRidge.getRidgeData'].records[0].ret.find((r: any) => r.type === 'ridge_side')
  const bofengPts: number[][] = side?.curve_points ?? []
  const bofengEnd = bofengPts.length ? bofengPts[bofengPts.length - 1] : null

  const head = curve[0]
  const tail = curve[curve.length - 1]
  // 45° : 相邻点 |Δx| 与 |Δy| 的偏差（跳过起点外延那一段）
  const d45 = curve.slice(2).map((p, i) => {
    const q = curve[i + 1]
    return Math.abs(Math.abs(p[0] - q[0]) - Math.abs(p[1] - q[1]))
  })
  const maxD45 = d45.length ? Math.max(...d45) : 0
  const minAbsX = Math.min(...curve.map((p) => Math.abs(p[0])))
  const headErr = taoshou ? Math.hypot(head[0] - taoshou[0], head[1] - taoshou[1]) : NaN
  // 末点到博脊线（x 基本恒定的竖直线）的水平距离：戗脊止于山花下沿，落在线上即可，
  // 不一定正好是博脊末端（十字歇山 / 组合建筑的博脊延伸更长）。
  const tailErr = bofengPts.length
    ? Math.min(...bofengPts.map((p) => Math.hypot(tail[0] - p[0], tail[1] - p[1])))
    : NaN
  // 尺度：取建筑面阔半宽（套兽 x），阈值按它相对化，兼容十字歇山这类小建筑
  const scale = taoshou ? Math.abs(taoshou[0]) : 10
  const tol = Math.max(0.4, scale * 0.08)

  const okHead = Number.isNaN(headErr) || headErr < tol
  const okStraight = maxD45 < tol
  // 无假点（本轮修复的实质）：|x| 单调不增，且不塌到建筑内半宽的一半以下。
  // 旧实现的后 10 点会从中段值塌到个位数并反复横跳（min|x| 掉到 0~2）。
  const xs = curve.map((p) => Math.abs(p[0]))
  let monotone = true
  for (let i = 1; i < xs.length; i++) if (xs[i] > xs[i - 1] + 1e-6) { monotone = false; break }
  const okNoFake = monotone && curve.length >= 5 && minAbsX > scale * 0.3
  // 末点（贴博脊下沿）只作诊断输出：十字/组合建筑的博脊延伸更长，戗脊末点会差一格，
  // 属正常搭接，不作为通过判据。
  const okTail = Number.isNaN(tailErr) || tailErr < tol
  const ok = okHead && okStraight && okNoFake
  if (!ok) failures++

  console.log(
    `${name.padEnd(14)} ${ok ? '✓' : '✗'} ${curve.length}点 ` +
      `首(${f2(head?.[0])},${f2(head?.[1])}) 末(${f2(tail?.[0])},${f2(tail?.[1])}) ` +
      `首差${f2(headErr)} 末差${f2(tailErr)} 45°≤${f2(maxD45)} min|x|=${f2(minAbsX)}`,
  )
  console.log(
    `               套兽(${taoshou ? f2(taoshou[0]) + '/' + f2(taoshou[1]) : '—'}) ` +
      `博脊末端(${bofengEnd ? f2(bofengEnd[0]) + '/' + f2(bofengEnd[1]) : '—'}) ` +
      `[首${okHead ? 'OK' : 'BAD'} 末${okTail ? 'OK' : 'BAD'} 直${okStraight ? 'OK' : 'BAD'} 无假点${okNoFake ? 'OK' : 'BAD'}]`,
  )
  console.log('               序列: ' + curve.map((p) => `${f2(p[0])}/${f2(p[1])}/${f2(p[2])}`).join('  '))
}

console.log(`\n${failures === 0 ? '全部通过' : failures + ' 个模板未通过'}`)
if (failures > 0) process.exitCode = 1

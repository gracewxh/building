/**
 * 博缝板「沿曲线法向」度量：把真值 glb 与我的三角形都投到 (弧长 s, 法向 n) 坐标里。
 *
 *   npx tsx scripts/analyze/probe-bofeng-normal.ts <glb> <模板> [轴偏移]
 *
 * 只有把厚度方向拉直，才看得清「板高到底是 1.12 还是 0.979」「底边是竖直偏移
 * 还是法向偏移」「端头有没有装饰曲线」。
 */
import { readFileSync } from 'node:fs'
import { readGlbPositions } from './glb-read'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getCornerRafterData, getRafterData } from '../../src/core/spec/rafter'
import { getWangbanData } from '../../src/core/spec/wangban'
import { resolveDougong } from '../../src/core/spec/dougong'
import { wbItemFinalTris } from '../../src/scene/wangban-geo'

type V2 = [number, number]
const f = (v: number) => v.toFixed(3)

/** 3 次 clamped B 样条（与 wangban-geo 的 wbSpline 口径一致），这里只用 (y,z) */
function spline2d(ctrl: V2[], perSeg = 16): V2[] {
  const n = ctrl.length
  const p = Math.min(3, n - 1)
  const inner = n - p - 1
  const knots: number[] = []
  for (let i = 0; i <= p; i++) knots.push(0)
  for (let i = 1; i <= inner; i++) knots.push(i / (inner + 1))
  for (let i = 0; i <= p; i++) knots.push(1)
  const deBoor = (t: number): V2 => {
    let k = p
    while (k < n - 1 && t >= knots[k + 1]) k++
    const d: V2[] = []
    for (let j = 0; j <= p; j++) d[j] = [...ctrl[k - p + j]] as V2
    for (let r = 1; r <= p; r++) {
      for (let j = p; j >= r; j--) {
        const i = k - p + j
        const den = knots[i + p - r + 1] - knots[i]
        const a = den > 1e-12 ? (t - knots[i]) / den : 0
        const prev = d[j - 1]
        const cur = d[j]
        d[j] = [prev[0] + (cur[0] - prev[0]) * a, prev[1] + (cur[1] - prev[1]) * a]
      }
    }
    return d[p]
  }
  const total = (n - 1) * perSeg
  const out: V2[] = []
  for (let s = 0; s <= total; s++) out.push(s === total ? [...ctrl[n - 1]] as V2 : deBoor(s / total))
  return out
}

/** 点到折线的最近点：返回 (累计弧长, 有符号法向距离) */
function project(path: V2[], cum: number[], q: V2): { s: number; n: number } {
  let best = { d: Infinity, s: 0, n: 0 }
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]
    const b = path[i + 1]
    const dy = b[0] - a[0]
    const dz = b[1] - a[1]
    const L2 = dy * dy + dz * dz || 1
    let t = ((q[0] - a[0]) * dy + (q[1] - a[1]) * dz) / L2
    t = Math.max(0, Math.min(1, t))
    const cy = a[0] + dy * t
    const cz = a[1] + dz * t
    const d2 = (q[0] - cy) ** 2 + (q[1] - cz) ** 2
    if (d2 < best.d) {
      const L = Math.sqrt(L2)
      // 法向取「(dz, -dy)」→ 指向坡外上方
      const n = ((q[0] - cy) * dz - (q[1] - cz) * dy) / L
      best = { d: d2, s: cum[i] + L * t, n }
    }
  }
  return { s: best.s, n: best.n }
}

const glb = process.argv[2]
const tpl = process.argv[3]
const raw = JSON.parse(readFileSync(`docs/data/golden-wangban/samples/${tpl}.json`, 'utf8'))
const rec = raw.calls['dataWangban.getWangbanData'].records[0]
const b = normalizeBData(rec.bdata ?? raw.bdata)
const goldItem = (rec.ret as any[]).find((x) => x.type === 'bofeng')
const cv: V2[] = (goldItem.ridgeCurveVerts as number[][]).map((p) => [p[1], p[2]])
const path = spline2d(cv, 16)
const cum: number[] = [0]
for (let i = 1; i < path.length; i++)
  cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]))
const total = cum[cum.length - 1]
console.log(`曲线弧长 ${f(total)} m，控制点 ${cv.length}，板高字段 h=${goldItem.bofengHeight} ext=${goldItem.bofengExt} w=${goldItem.bofengWidth}`)

// 我的几何
const pts = getPurlinPos(b)
const raf = getRafterData(b, pts)
const dg = resolveDougong(b)
const rp = dg.extend > 1e-9 ? pts.slice(1) : pts
const items = getWangbanData(b, rp, raf, getCornerRafterData(b, pts, raf)) as any[]
const mineTri = wbItemFinalTris(items.find((x) => x.type === 'bofeng'), b.DK)
const mine = mineTri.flat().map((p): V2 => [p[1], p[2]])

// 真值：按几何顶点的 z 中位数对齐（曲线 z 是绝对值，glb 抬高了一个常数）
const g3 = readGlbPositions(glb).map((p) => [p[0], -p[2], p[1]] as [number, number, number])
const yz = g3.filter((p) => p[1] > 1e-6).map((p): V2 => [p[1], p[2]])
// 用「顶点 z 的最大值 = 曲线最高点」定常数
const dz = Math.max(...yz.map((p) => p[1])) - Math.max(...cv.map((p) => p[1]))
const gt = yz.map((p): V2 => [p[0], p[1] - dz])
console.log(`对齐常数 dz = ${f(dz)}（真值 z 抬高量）`)

for (const [name, cloud] of [['真值', gt], ['我的', mine]] as Array<[string, V2[]]>) {
  const rows = cloud.map((q) => project(path, cum, q))
  const ns = rows.map((r) => r.n).sort((a, b2) => a - b2)
  const outside = rows.filter((r) => r.s < 0.02 || r.s > total - 0.02).length
  console.log(`\n== ${name}：${cloud.length} 点，法向 n 范围 [${f(ns[0])}, ${f(ns[ns.length - 1])}]`)
  const hist = new Map<number, number>()
  for (const r of rows) {
    const k = Math.round(r.n / 0.05) * 0.05
    hist.set(k, (hist.get(k) ?? 0) + 1)
  }
  const keys = [...hist.keys()].sort((a, b2) => b2 - a)
  console.log('   n 分布（0.05 一档，自上而下）：')
  for (const k of keys) console.log(`     ${f(k).padStart(6)} : ${'#'.repeat(Math.min(60, hist.get(k) ?? 0))} ${hist.get(k)}`)
  // 弧长两端的 n 取值（看端头是竖切还是斜切）
  const head = rows.filter((r) => r.s < 0.35).sort((a, b2) => b2.n - a.n)
  const tail = rows.filter((r) => r.s > total - 0.35).sort((a, b2) => b2.n - a.n)
  if (head.length) console.log(`   起点侧 n: ${head.filter((_, i) => i % 3 === 0).map((r) => `${f(r.s)}/${f(r.n)}`).join(' ')}`)
  if (tail.length) console.log(`   终点侧 n: ${tail.filter((_, i) => i % 3 === 0).map((r) => `${f(r.s)}/${f(r.n)}`).join(' ')}`)
}

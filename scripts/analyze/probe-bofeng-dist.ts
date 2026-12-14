/**
 * 博缝板**曲面距离**探针 —— 把真值 glb 的每个顶点投到我的三角形上取最近距离。
 *
 *   npx tsx scripts/analyze/probe-bofeng-dist.ts <glb> <模板> [dz]
 *
 * 比按进深分箱靠谱：顶点稀疏、脊部很陡时，分箱的「上/下缘」会被相邻弧段污染，
 * 而点到三角面片的距离是唯一的几何量。同时按弧长分三段（檐口/中段/脊端）报，
 * 免得一处偏差被平均值吃掉。
 */
import { readFileSync } from 'node:fs'
import { readGlbPositions } from './glb-read'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getCornerRafterData, getRafterData } from '../../src/core/spec/rafter'
import { getWangbanData } from '../../src/core/spec/wangban'
import { resolveDougong } from '../../src/core/spec/dougong'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { wbItemFinalTris } from '../../src/scene/wangban-geo'

type V3 = [number, number, number]
const f = (v: number) => v.toFixed(3)

/** 点到三角形的最近距离 */
function ptTri(p: V3, a: V3, b: V3, c: V3): number {
  const sub = (u: V3, v: V3): V3 => [u[0] - v[0], u[1] - v[1], u[2] - v[2]]
  const dot = (u: V3, v: V3) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  const ab = sub(b, a)
  const ac = sub(c, a)
  const ap = sub(p, a)
  const d1 = dot(ab, ap)
  const d2 = dot(ac, ap)
  if (d1 <= 0 && d2 <= 0) return Math.hypot(...ap)
  const bp = sub(p, b)
  const d3 = dot(ab, bp)
  const d4 = dot(ac, bp)
  if (d3 >= 0 && d4 <= d3) return Math.hypot(...bp)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    const q: V3 = [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]
    return Math.hypot(...sub(p, q))
  }
  const cp = sub(p, c)
  const d5 = dot(ab, cp)
  const d6 = dot(ac, cp)
  if (d6 >= 0 && d5 <= d6) return Math.hypot(...cp)
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    const q: V3 = [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]
    return Math.hypot(...sub(p, q))
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    const q: V3 = [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]
    return Math.hypot(...sub(p, q))
  }
  // 面内
  const den = 1 / (va + vb + vc)
  const v = vb * den
  const w2 = vc * den
  const q: V3 = [a[0] + ab[0] * v + ac[0] * w2, a[1] + ab[1] * v + ac[1] * w2, a[2] + ab[2] * v + ac[2] * w2]
  return Math.hypot(...sub(p, q))
}

const glb = process.argv[2]
const tpl = process.argv[3]
const dzArg = process.argv[4]

const raw = JSON.parse(readFileSync(`docs/data/golden-wangban/samples/${tpl}.json`, 'utf8'))
const rec = raw.calls['dataWangban.getWangbanData'].records[0]
const b = normalizeBData(rec.bdata ?? raw.bdata)
const prof = (rec.args[1] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
const items = getWangbanData(b, prof, rec.args[2] as never, (rec.args[3] ?? []) as never) as never[]
const bf = (items as Array<{ type: string }>).find((x) => x.type === 'bofeng')!
const tris = wbItemFinalTris(bf as never, b.DK) as unknown as Array<[V3, V3, V3]>

// 真值 → 项目轴；dz 用「我的 z 最大」对「真值 z 最大」对齐（也可以手给）
const g0 = readGlbPositions(glb).map((p): V3 => [p[0], -p[2], p[1]])
const dz = dzArg ? Number(dzArg) : Math.max(...g0.map((p) => p[2])) - Math.max(...tris.flat().map((p) => p[2]))
const gold = g0.map((p): V3 => [p[0], p[1], p[2] - dz])

const yMax = Math.max(...gold.map((p) => Math.abs(p[1])))
let sum = 0
let max = 0
let worst: V3 | null = null
const seg: Array<{ n: number; sum: number; max: number }> = [
  { n: 0, sum: 0, max: 0 }, // 脊端 |y| < 1/3
  { n: 0, sum: 0, max: 0 },
  { n: 0, sum: 0, max: 0 }, // 檐口
]
const ds: number[] = []
for (const p of gold) {
  let d = Infinity
  for (const t of tris) {
    const v = ptTri(p, t[0], t[1], t[2])
    if (v < d) d = v
  }
  ds.push(d)
  sum += d
  if (d > max) {
    max = d
    worst = p
  }
  const k = Math.min(2, Math.floor((Math.abs(p[1]) / yMax) * 3))
  seg[k].n++
  seg[k].sum += d
  if (d > seg[k].max) seg[k].max = d
}
ds.sort((a, c) => a - c)
console.log(`真值 ${gold.length} 点  dz=${f(dz)}  我的三角 ${tris.length}`)
console.log(
  `点到面距离：均值 ${f(sum / ds.length)}  中位 ${f(ds[Math.floor(ds.length / 2)])}  ` +
    `p90 ${f(ds[Math.floor(ds.length * 0.9)])}  max ${f(max)} @ (${worst!.map(f).join(', ')})`,
)
for (const [i, name] of ['脊端(0~1/3)', '中段', '檐口(2/3~1)'].entries()) {
  const s = seg[i]
  if (!s.n) continue
  console.log(`  ${name.padEnd(12)} n=${String(s.n).padStart(5)}  均值 ${f(s.sum / s.n)}  max ${f(s.max)}`)
}

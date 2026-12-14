/**
 * 山花板**曲面距离**探针：把真值 glb（Blender 真建后导出、含 CURVE/镜像/裁切）
 * 的顶点投到我的三角形，取最近距离。按 |y| 分三段（脊端 / 中段 / 檐口端）报。
 *
 *   npx tsx scripts/analyze/probe-shanhua-dist.ts <glb> <模板> [面板序号]
 *
 * 平移按「最大 x / 最大 |y| / 最大 z」三点对齐 —— 形状对时三者一致，
 * 残差就是几何误差（平移量本身由台基/出檐口径决定，另有 bbox 对照）。
 */
import { readFileSync } from 'node:fs'
import { readGlbPositions } from './glb-read'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getWangbanData, type WangbanItem } from '../../src/core/spec/wangban'
import { wbItemFinalTris } from '../../src/scene/wangban-geo'

type V3 = [number, number, number]
const f = (v: number) => +v.toFixed(4)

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
  const cp = sub(p, c)
  const d5 = dot(ab, cp)
  const d6 = dot(ac, cp)
  if (d6 >= 0 && d5 <= d6) return Math.hypot(...cp)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return Math.hypot(...sub(p, [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]))
  }
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return Math.hypot(...sub(p, [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]))
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return Math.hypot(...sub(p, [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]))
  }
  const den = 1 / (va + vb + vc)
  const v = vb * den
  const w2 = vc * den
  return Math.hypot(...sub(p, [
    a[0] + ab[0] * v + ac[0] * w2,
    a[1] + ab[1] * v + ac[1] * w2,
    a[2] + ab[2] * v + ac[2] * w2,
  ]))
}

const glb = process.argv[2]
const tpl = process.argv[3]
const panel = Number(process.argv[4] ?? 0)

const raw = JSON.parse(readFileSync(`docs/data/golden-wangban/samples/${tpl}.json`, 'utf8'))
const rec = raw.calls['dataWangban.getWangbanData'].records[0]
const b = normalizeBData(rec.bdata ?? raw.bdata)
const prof = (rec.args[1] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
const items = getWangbanData(b, prof, rec.args[2] as never, (rec.args[3] ?? []) as never) as WangbanItem[]
const shs = items.filter((x) => x.type === 'shanhua')
const it = shs[Math.min(panel, shs.length - 1)]
const tris = wbItemFinalTris(it, b.DK) as unknown as V3[][]
const my = tris.flat()

// 真值 → 项目轴（up(x,y,z)=[x,z,y] → 项目 = (gx, −gz, gy)）
// glb 里若有主/抱两栋（`山花板` + `山花板.001`），用第 5 个参数按 y 过滤
const keepY = process.argv[5] ? Number(process.argv[5]) : null
// 板子导出时常带着对象原点（`setOrigin` 前后不同建筑不一样）→ 取**局部坐标**，
// 再用 bbox 三个极值点对齐（形状对时三者一致）
const g0 = readGlbPositions(glb, { local: true })
  .map((p): V3 => [p[0], -p[2], p[1]])
  .filter((p) => keepY === null || p[1] > keepY)
const dmax = (arr: V3[], k: number) => Math.max(...arr.map((p) => (k === 1 ? Math.abs(p[1]) : p[k])))
const dx = dmax(my, 0) - dmax(g0, 0)
const dy = dmax(my, 1) - dmax(g0, 1)
const dz = dmax(my, 2) - dmax(g0, 2)
const gold = g0.map((p): V3 => [p[0] + dx, p[1] + dy, p[2] + dz])

const yMax = dmax(gold, 1)
const seg = [
  { n: 0, s: 0, m: 0 },
  { n: 0, s: 0, m: 0 },
  { n: 0, s: 0, m: 0 },
]
let sum = 0
let max = 0
let worst: V3 | null = null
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
  seg[k].s += d
  if (d > seg[k].m) seg[k].m = d
}
ds.sort((a, c) => a - c)
console.log(`${tpl} 面板${panel}  真值 ${gold.length} 点  我的三角 ${tris.length}  平移 ${[dx, dy, dz].map(f).join(', ')}`)
console.log(
  `点到面：均值 ${f(sum / ds.length)}  中位 ${f(ds[Math.floor(ds.length / 2)])}  ` +
    `p90 ${f(ds[Math.floor(ds.length * 0.9)])}  max ${f(max)} @ (${worst!.map(f).join(', ')})`,
)
for (const [i, name] of ['脊端(0~1/3)', '中段', '檐口端(2/3~1)'].entries()) {
  const s = seg[i]
  if (!s.n) continue
  console.log(`  ${name.padEnd(12)} n=${String(s.n).padStart(4)}  均值 ${f(s.s / s.n)}  max ${f(s.m)}`)
}

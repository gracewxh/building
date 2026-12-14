/**
 * 博缝板两个大面的法向统计 —— 检查「外皮朝外、内皮朝内」是否被挤出绕向搞反。
 *
 * 只数 |n_x| > 0.9 的三角（两个大面），按面积加权累加 n_x：
 * 外皮（x 最大那侧）应给出正面积份额，内皮给出负份额；两者同号就说明
 * 有一面朝里（`up()` 换手后再经 DoubleSide 补偿，会整块发暗）。
 *
 *   npx tsx scripts/analyze/probe-bofeng-normal-x.ts <模板> [glb]
 */
import { readFileSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getWangbanData } from '../../src/core/spec/wangban'
import { wbItemFinalTris } from '../../src/scene/wangban-geo'

type V3 = [number, number, number]
const tpl = process.argv[2] ?? '三间悬山'
const raw = JSON.parse(readFileSync(`docs/data/golden-wangban/samples/${tpl}.json`, 'utf8'))
const rec = raw.calls['dataWangban.getWangbanData'].records[0]
const b = normalizeBData(rec.bdata ?? raw.bdata)
const prof = (rec.args[1] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
const items = getWangbanData(b, prof, rec.args[2] as never, (rec.args[3] ?? []) as never) as never[]
const bf = (items as Array<{ type: string }>).find((x) => x.type === 'bofeng') as never
if (!bf) throw new Error('找不到 bofeng')
const tris = wbItemFinalTris(bf, b.DK) as unknown as Array<[V3, V3, V3]>

// 两块板（±x 山面）都要判：外皮朝「远离 0」、内皮朝 0
const ax = tris.flat().map((p) => Math.abs(p[0]))
const mid = (Math.min(...ax) + Math.max(...ax)) / 2
const side = { outer: 0, inner: 0, outerArea: 0, innerArea: 0 }
for (const [a, b2, c] of tris) {
  const u: V3 = [b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]]
  const v: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const nx = u[1] * v[2] - u[2] * v[1]
  const ny = u[2] * v[0] - u[0] * v[2]
  const nz = u[0] * v[1] - u[1] * v[0]
  const len = Math.hypot(nx, ny, nz)
  if (!len) continue
  if (Math.abs(nx / len) < 0.9) continue
  const area = len / 2
  const cx = (a[0] + b2[0] + c[0]) / 3
  const k = Math.abs(cx) > mid ? 'outer' : 'inner'
  const want = k === 'outer' ? Math.sign(cx) : -Math.sign(cx)
  side[`${k}Area`] += area
  side[k] += ((nx / len) * want > 0 ? 1 : -1) * area
}
const f = (v: number) => v.toFixed(4)
console.log(
  `外皮 面积 ${f(side.outerArea)} 朝外份额 ${f(side.outer / (side.outerArea || 1))} | ` +
    `内皮 面积 ${f(side.innerArea)} 朝内份额 ${f(side.inner / (side.innerArea || 1))}`,
)
console.log(side.outer > 0 && side.inner > 0 ? 'OK 外朝外、内朝内' : '注意 有面朝里')

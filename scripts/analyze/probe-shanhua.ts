/**
 * 山花板探针：打印山花/博缝板件的定位字段与我的三角形包围盒，
 * 用来和 Blender 真建（五间歇山 / 五间歇山前后廊 / 平行式抱厦）逐数对照。
 *
 *   npx tsx scripts/analyze/probe-shanhua.ts [模板]
 */
import { readFileSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getWangbanData, type WangbanItem } from '../../src/core/spec/wangban'
import { wbItemFinalTris } from '../../src/scene/wangban-geo'

type V3 = [number, number, number]
const f = (v: number) => +v.toFixed(4)
const tpl = process.argv[2] ?? '五间歇山'

const raw = JSON.parse(readFileSync(`docs/data/golden-wangban/samples/${tpl}.json`, 'utf8'))
const rec = raw.calls['dataWangban.getWangbanData'].records[0]
const b = normalizeBData(rec.bdata ?? raw.bdata)
const prof = (rec.args[1] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
const items = getWangbanData(b, prof, rec.args[2] as never, (rec.args[3] ?? []) as never) as WangbanItem[]
console.log(`${tpl}  DK=${f(b.DK)}  rs=${b.roof_style} ps=${b.paint_style} rc=${b.rafter_count}`)

const box = (ts: number[][][]) => {
  const mn = [1e9, 1e9, 1e9]
  const mx = [-1e9, -1e9, -1e9]
  for (const t of ts) for (const p of t) for (let k = 0; k < 3; k++) {
    mn[k] = Math.min(mn[k], p[k])
    mx[k] = Math.max(mx[k], p[k])
  }
  return `${mn.map(f).join(', ')} .. ${mx.map(f).join(', ')}`
}

for (const it of items) {
  if (it.type !== 'bofeng' && it.type !== 'shanhua') continue
  const tris = wbItemFinalTris(it, b.DK) as unknown as number[][][]
  const extra =
    it.type === 'shanhua'
      ? ` zCut=${f(it.shanhuaZCut ?? NaN)} x=${f(it.shanhuaX ?? NaN)} w=${f(it.shanhuaWidth ?? NaN)}`
      : ` curveX=${f((it.ridgeCurveVerts ?? [[0, 0, 0]])[0][0])} w=${f(it.bofengWidth ?? NaN)} h=${f(it.bofengDrawH ?? NaN)}`
  console.log(`  ${it.type.padEnd(8)} 三角 ${String(tris.length).padStart(4)}  ${box(tris)}${extra}`)
}

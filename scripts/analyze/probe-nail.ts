/**
 * 雪花钉探针：打印 `bofeng_nail` 件的朵数、每朵中心、球半径 / 环半径，
 * 对照源码 `__buildBofengNails` 的判据（硬山不做、歇山仿宋不做、歇山跳过檐口椽）。
 *
 *   npx tsx scripts/analyze/probe-nail.ts 五间歇山
 *   npx tsx scripts/analyze/probe-nail.ts 三间硬山
 */
import { readFileSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getWangbanData } from '../../src/core/spec/wangban'
import { wbItemFinalTris } from '../../src/scene/wangban-geo'

const tpl = process.argv[2] ?? '五间歇山'
const raw = JSON.parse(readFileSync(`docs/data/golden-wangban/samples/${tpl}.json`, 'utf8'))
const rec = raw.calls['dataWangban.getWangbanData'].records[0]
const b = normalizeBData(rec.bdata ?? raw.bdata)
const prof = (rec.args[1] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
const items = getWangbanData(b, prof, rec.args[2] as never, (rec.args[3] ?? []) as never) as never[]
const f = (v: number) => +v.toFixed(4)

const bf = (items as Array<Record<string, unknown>>).find((x) => x.type === 'bofeng')!
const nail = (items as Array<Record<string, unknown>>).find((x) => x.type === 'bofeng_nail')
console.log(
  `${tpl}  rs=${b.roof_style} paint=${b.paint_style} rc=${b.rafter_count} DK=${b.DK}`,
  `| bofeng.useNails=${String(bf?.useNails)}`,
  `| nail=${nail ? `yes 朵 ${(nail.nailCenters as number[][]).length} r ${f(nail.nailR as number)} span ${f(nail.nailSpan as number)}` : 'no'}`,
)
if (nail) {
  const cs = nail.nailCenters as number[][]
  console.log(
    '  centers',
    cs.map((p) => `(x ${f(p[0])}, y ${f(p[1])}, z ${f(p[2])})`).join(' '),
  )
  const tris = wbItemFinalTris(nail as never, b.DK) as unknown as unknown[]
  console.log('  三角（含镜像）', tris.length)
}

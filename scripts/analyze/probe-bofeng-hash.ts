/**
 * 博缝板三角校验和：`<模板> <屋顶形式>` 下把 bofeng 的最终三角形取个指纹，
 * 用来证明「歇山保持原样」是逐字节一致的（改前后各跑一次比数）。
 *
 *   npx tsx scripts/analyze/probe-bofeng-hash.ts 五间歇山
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
let cnt = 0
let sum = 0
let h = 2166136261
for (const it of items as Array<{ type: string }>) {
  if (it.type !== 'bofeng') continue
  const tris = wbItemFinalTris(it as never, b.DK) as unknown as Array<[number[], number[], number[]]>
  cnt += tris.length
  for (const t of tris)
    for (const p of t)
      for (const v of p) {
        sum += v
        h = Math.imul(h ^ Math.round(v * 1e6), 16777619)
      }
}
console.log(`${tpl}  三角 ${cnt}  坐标和 ${sum.toFixed(6)}  fnv ${(h >>> 0).toString(16)}`)

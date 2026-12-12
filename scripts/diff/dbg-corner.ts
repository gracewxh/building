import { readFileSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getCornerRafterData } from '../../src/core/spec/rafter'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getWangbanData } from '../../src/core/spec/wangban'

const name = process.argv[2] ?? '三间庑殿带月台'
const s = JSON.parse(readFileSync(`docs/data/golden-wangban/samples/${name}.json`, 'utf8'))
const rec = s.calls['dataWangban.getWangbanData'].records[0]
const b = normalizeBData(rec.bdata ?? s.bdata)
const prof = rec.args[1].map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] }))
const corner = getCornerRafterData(b, getPurlinPos(b), rec.args[2] as never)
const crs = corner.filter((r) => r.type === 'corner_rafter')
console.log('corner items', corner.length, 'cr', crs.length)
const wb = getWangbanData(b, prof, rec.args[2] as never, corner as never)
const wcr = wb.find((x) => x.type === 'wangban_corner_rafter')
const gcr = rec.ret.find((x: { type: string }) => x.type === 'wangban_corner_rafter')
console.log('mine startPoints', wcr?.crStartPoints?.length, 'gold', gcr.cr_start_points.length)
for (let i = 0; i < 3; i++) {
  console.log(' m', wcr?.crStartPoints?.[i]?.map((v) => +v.toFixed(3)))
  console.log(' g', gcr.cr_start_points[i].map((v: number) => +v.toFixed(3)))
}
console.log('mine ends[0]', wcr?.crEnds?.[0]?.map((v) => +v.toFixed(3)), 'gold', gcr.cr_ends[0].map((v: number) => +v.toFixed(3)))
console.log('gold corner_rafter[0].start_point', s.calls['dataWangban.getWangbanData'].records[0].args[3].filter((x: { type: string }) => x.type === 'corner_rafter')[0].start_point)

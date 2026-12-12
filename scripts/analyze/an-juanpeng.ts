/** 卷棚望板 wangban_juanpeng 回归：剖面 vs curve_points */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'docs/data/golden-wangban/samples'
const TYPES = new Set(['wangban_juanpeng', 'xiangyanban', 'shanwall'])

const f3 = (v: number) => v.toFixed(4)

for (const f of readdirSync(DIR)) {
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataWangban.getWangbanData']
  if (!call) continue
  for (const [ri, rec] of call.records.entries()) {
    const prof = (rec.args?.[1] ?? []).map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] }))
    const hits = rec.ret.filter((x: { type: string }) => TYPES.has(x.type))
    if (!hits.length) continue
    const b = rec.bdata
    console.log(`\n### ${s.template}#${ri}  rs=${b.roof_style} DK=${f3(b.DK)} xr=${b.x_rooms} yr=${b.y_rooms}`)
    console.log('prof: ' + prof.map((p: { x: number; y: number; z: number }) => `(${f3(p.x)},${f3(p.y)},${f3(p.z)})`).join(' '))
    for (const it of hits) {
      console.log(`  [${it.type}] ` + JSON.stringify(it))
    }
  }
}

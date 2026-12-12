import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getWangbanData } from '../../src/core/spec/wangban'
const DIR = 'docs/data/golden-wangban/samples'
for (const f of readdirSync(DIR)) {
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataWangban.getWangbanData']
  if (!call) continue
  for (const [ri, rec] of call.records.entries()) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const prof = (rec.args?.[1] ?? []).map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] }))
    const mine = getWangbanData(b, prof, rec.args?.[2] ?? [], []) as any[]
    const g = (rec.ret ?? []).filter((x: any) => x.type === 'bofeng').length
    const m = mine.filter((x) => x.type === 'bofeng').length
    if (g !== m) console.log(`${s.template}#${ri} rs=${b.roof_style} gold=${g} mine=${m}`)
  }
}

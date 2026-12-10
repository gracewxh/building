import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'

const DIR = 'docs/data/golden2/samples'
const want = new Set(['九间庑殿周围廊', '四出抱厦', '工字顶组合', '楼阁示例-D', '亭子-重檐'])
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json')).sort()) {
  const d = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  if (!d.ok || !want.has(d.template)) continue
  const cr = d.calls['dataRafter.getRafterData']
  if (!cr) continue
  const seen = new Set<string>()
  for (const rec of cr.records) {
    const inst = (rec.stack?.[0] ?? '').split('#').pop()!
    if (seen.has(inst)) continue
    seen.add(inst)
    if (!rec.bdata) continue
    const b = normalizeBData(rec.bdata)
    const pts = getPurlinPos(b)
    const dg = b.dg_extend ?? 0
    const yIdx = Math.min(dg > 1e-9 && b.roof_style !== 8 ? 2 : 1, pts.length - 1)
    const gap = Math.round(3 * b.DK * 1e6) / 1e6
    const W = pts[yIdx].y
    console.log(
      `${d.template.padEnd(16)} ${inst.padEnd(14)} DK=${b.DK.toString().padEnd(6)}`,
      `y[${yIdx}]=${W.toPrecision(18)}`,
      `W/gap=${(W / gap).toPrecision(18)}`,
      `floor=${Math.floor(W / gap)} ceil-1=${Math.ceil(W / gap) - 1}`,
    )
  }
}

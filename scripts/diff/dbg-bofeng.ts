/** 对照 bofeng v0 与剖面：mine vs gold */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getWangbanData } from '../../src/core/spec/wangban'
import { resolveDougong } from '../../src/core/spec/dougong'

const DIR = 'docs/data/golden-wangban/samples'
const only = process.argv.slice(2)

for (const f of readdirSync(DIR)) {
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataWangban.getWangbanData']
  if (!call) continue
  if (only.length && !only.some((o) => s.template.includes(o))) continue
  for (const rec of call.records) {
    const gold = (rec.ret ?? []).find((x: { type: string }) => x.type === 'bofeng')
    if (!gold) continue
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const prof = (rec.args?.[1] ?? []).map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] }))
    const mine = getWangbanData(b, prof, rec.args?.[2] ?? [], []) as unknown as {
      type: string
      ridgeCurveVerts?: number[][]
    }[]
    const m = mine.find((x) => x.type === 'bofeng')
    const gv = gold.ridgeCurveVerts as number[][]
    const mv = m?.ridgeCurveVerts ?? []
    const dg = resolveDougong(b)
    console.log(`  ext gold=${(gold.bofengExt / b.DK).toFixed(4)}DK mine=${((m as any)?.bofengExt / b.DK).toFixed(4)}DK  h gold=${(gold.bofengHeight / b.DK).toFixed(4)}DK mine=${((m as any)?.bofengHeight / b.DK).toFixed(4)}DK  w gold=${(gold.bofengWidth / b.DK).toFixed(4)}DK`)
    console.log(`\n## ${s.template}  rs=${b.roof_style} DK=${b.DK.toFixed(3)} dgext=${dg.extend.toFixed(4)} prof0=(${prof[0].y.toFixed(3)},${prof[0].z.toFixed(3)}) profN=(${prof[prof.length - 1].y.toFixed(3)},${prof[prof.length - 1].z.toFixed(3)})`)
    for (let i = 0; i < Math.max(gv.length, mv.length); i++) {
      const g = gv[i]
      const m2 = mv[i]
      const d = g && m2 ? Math.hypot(g[0] - m2[0], g[1] - m2[1], g[2] - m2[2]) : NaN
      console.log(
        `  v${i} gold=(${g ? g.map((v) => v.toFixed(4)).join(',') : '—'})  mine=(${m2 ? m2.map((v) => v.toFixed(4)).join(',') : '—'})  Δ=${d.toFixed(4)}`,
      )
    }
  }
}

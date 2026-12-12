import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
const DIR = 'docs/data/golden-wangban/samples'
for (const f of readdirSync(DIR)) {
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataWangban.getWangbanData']
  if (!call) continue
  for (const rec of call.records) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const gold = (rec.args[1] as number[][]).map((a) => a.slice(0, 3))
    const p = getPurlinPos(b).map((q) => [q.x, q.y, q.z])
    // 找最佳偏移
    let best = -1, berr = Infinity
    for (let off = 0; off <= Math.max(0, p.length - gold.length); off++) {
      let e = 0
      for (let i = 0; i + off < p.length && i < gold.length; i++) {
        e += Math.hypot(gold[i][0] - p[i + off][0], gold[i][1] - p[i + off][1], gold[i][2] - p[i + off][2])
      }
      if (e < berr) { berr = e; best = off }
    }
    console.log(`${f.replace('.json', '').padEnd(14)} use_dg=${b.use_dg ? 1 : 0} gold=${gold.length} purlin=${p.length} off=${best} err=${berr.toFixed(6)}`)
  }
}

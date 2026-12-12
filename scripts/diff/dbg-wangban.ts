import { readFileSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getWangbanData } from '../../src/core/spec/wangban'
const name = process.argv[2] ?? '七间歇山周围廊'
const s = JSON.parse(readFileSync(`docs/data/golden-wangban/samples/${name}.json`, 'utf8'))
const call = s.calls['dataWangban.getWangbanData']
for (const [ri, rec] of call.records.entries()) {
  const b = normalizeBData(rec.bdata ?? s.bdata)
  const prof = rec.args[1].map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] }))
  console.log('### record', ri, 'DK', b.DK, 'profile', JSON.stringify(prof.map((p: { x: number; y: number; z: number }) => [p.x, p.y, p.z])))
  const mine = getWangbanData(b, prof, rec.args[2] as never)
  for (const t of ['wangban_fb', 'wangban_lr', 'wangban_tympanum', 'wangban_flywang']) {
    const g = rec.ret.filter((x: any) => x.type === t)
    const m = mine.filter((x) => x.type === t)
    console.log('==', t, 'gold', g.length, 'mine', m.length)
    for (let i = 0; i < Math.min(g.length, m.length); i++) {
      const gi = g[i]
      console.log('  g', JSON.stringify(gi.location), JSON.stringify(gi.dimensions), JSON.stringify(gi.rotation), 'ext', gi.extend_hyp)
      console.log('  m', JSON.stringify(m[i].location.map((v) => +v.toFixed(4))), JSON.stringify(m[i].dimensions.map((v) => +v.toFixed(4))), JSON.stringify(m[i].rotation.map((v) => +v.toFixed(4))), 'ext', +m[i].extendHyp.toFixed(4))
    }
  }
}

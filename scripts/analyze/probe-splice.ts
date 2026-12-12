import { COMBO_PRESETS } from '../../src/core/spec/combo'
import { computeSpliceCuts } from '../../src/core/spec/splice'

const fmt = (c: { mode: string; planes: { n: number[]; d: number }[] }) =>
  `${c.mode}[${c.planes
    .map((p) => {
      const n = p.n.map((v) => (v === 0 ? '0' : v > 0 ? '+' : '-')).join('')
      return `${n}${p.d.toFixed(2)}`
    })
    .join(' ')}]`

for (const p of COMBO_PRESETS) {
  const cuts = computeSpliceCuts(p.instances as any)
  const hit = cuts
    .map((arr, i) => (arr && arr.length ? `${p.instances[i].id}: ` + arr.map(fmt).join(' + ') : null))
    .filter(Boolean)
  if (hit.length) console.log(p.id, '=>', hit.join(' | '))
}

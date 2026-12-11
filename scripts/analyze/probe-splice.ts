import { COMBO_PRESETS } from '../../src/core/spec/combo'
import { computeSpliceCuts } from '../../src/core/spec/splice'
for (const p of COMBO_PRESETS) {
  const cuts = computeSpliceCuts(p.instances as any)
  const hit = cuts
    .map((arr, i) => (arr && arr.length ? `${p.instances[i].id}: ` + arr.map((c) => `${c.keep}${c.z.toFixed(2)}`).join('+') : null))
    .filter(Boolean)
  if (hit.length) console.log(p.id, '=>', hit.join(' | '))
}

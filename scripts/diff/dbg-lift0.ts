import { readFileSync } from 'node:fs'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getLiftRatio, purlinStepCount, stepSpans } from '../../src/core/spec/purlin'

const cases: [string, string][] = [
  ['四出抱厦', '上檐'],
  ['楼阁示例-C', '楼阁示例C.重楼'],
  ['楼阁示例-C', '楼阁示例C.重檐'],
  ['三间悬山', '三间悬山'],
]
for (const [name, inst] of cases) {
  const doc = JSON.parse(readFileSync(`docs/data/golden2/samples/${name}.json`, 'utf8'))
  const b: BData = normalizeBData(doc.buildings?.[inst]?.bdata ?? doc.bdata)
  const n = purlinStepCount(b)
  const sx = stepSpans(b, n)
  const lift = getLiftRatio(b, n, sx)
  console.log(`${name}/${inst}: jz=${b.juzhe} rs=${b.roof_style} rh=${b.roof_height} rc=${b.rafter_count} n=${n}`)
  console.log(`  sx=${sx.map((x) => x.toFixed(5)).join(', ')}`)
  console.log(`  lift=${lift.map((x) => x.toFixed(6)).join(', ')}  lift0=${lift[0].toFixed(6)}`)
}

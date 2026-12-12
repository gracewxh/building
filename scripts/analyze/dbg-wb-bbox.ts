import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData, getCornerRafterData } from '../../src/core/spec/rafter'
import { resolveDougong } from '../../src/core/spec/dougong'
import { getWangbanData } from '../../src/core/spec/wangban'
import { COMBO_PRESETS } from '../../src/core/spec/combo'
import { wbItemFinalTris } from '../../src/scene/wangban-geo'

const want = process.argv[2] ?? '十字歇山'
const p = COMBO_PRESETS.find((x) => x.id === want) ?? COMBO_PRESETS[0]
for (const inst of p.instances) {
  const b = inst.b
  const pts = getPurlinPos(b)
  const raft = getRafterData(b, pts)
  const cnr = getCornerRafterData(b, pts, raft)
  const dg = resolveDougong(b)
  const rp = dg.extend > 1e-9 ? pts.slice(1) : pts
  const items = getWangbanData(b, rp, raft, cnr)
  console.log(`\n== ${p.id}/${inst.id} rs=${b.roof_style} DK=${b.DK.toFixed(4)} 架子=${rfmt(p)}`)
  console.log('  檩位 z:', pts.map((q) => q.z.toFixed(2)).join(' '), ' y:', pts.map((q) => q.y.toFixed(2)).join(' '))
  const byType = new Map<string, { min: number[]; max: number[]; n: number; tris: number }>()
  for (const it of items) {
    const tris = wbItemFinalTris(it, b.DK)
    const o = byType.get(it.type) ?? { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9], n: 0, tris: 0 }
    o.n++
    o.tris += tris.length
    for (const t of tris) for (const q of t) for (let k = 0; k < 3; k++) {
      o.min[k] = Math.min(o.min[k], q[k]); o.max[k] = Math.max(o.max[k], q[k])
    }
    byType.set(it.type, o)
  }
  for (const [k, o] of byType) {
    console.log(`  ${k.padEnd(24)} n=${o.n} tris=${String(o.tris).padStart(5)}  x[${o.min[0].toFixed(2)},${o.max[0].toFixed(2)}] y[${o.min[1].toFixed(2)},${o.max[1].toFixed(2)}] z[${o.min[2].toFixed(2)},${o.max[2].toFixed(2)}]`)
  }
}
function rfmt(p: any) { return p.id }

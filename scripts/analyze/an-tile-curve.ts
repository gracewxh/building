/**
 * 核对 tile_curve / side_curve / eave_curve 与上游剖面（purlinPos / rafterPos）的关系。
 *
 * 目标：找出瓦面三条曲线的点到底由哪些量派生，以及 z 的绝对基准。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData } from '../../src/core/spec/rafter'
import { resolveDougong } from '../../src/core/spec/dougong'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile/samples'
const only = process.argv[2]

for (const f of readdirSync(DIR)) {
  if (only && !f.includes(only)) continue
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataTile.getGridData']
  if (!call) continue
  const rec = call.records[0]
  const b = normalizeBData(rec.bdata ?? s.bdata)
  const dk = b.DK
  const pu = getPurlinPos(b)
  const dg = resolveDougong(b)
  const rp = dg.extend > 1e-9 ? pu.slice(1) : pu

  console.log(`\n===== ${f.replace('.json', '')} rs=${b.roof_style} use_dg=${b.use_dg} ext=${dg.extend.toFixed(3)} DK=${dk.toFixed(4)}`)
  console.log('  purlin  z:', pu.map((p) => p.z.toFixed(3)).join(' '), '| y:', pu.map((p) => p.y.toFixed(3)).join(' '), '| x:', pu[0].x.toFixed(3))
  console.log('  rafter  z:', rp.map((p) => p.z.toFixed(3)).join(' '), '| y:', rp.map((p) => p.y.toFixed(3)).join(' '))

  for (const g of rec.ret) {
    const tc = g.tile_curve.curve_points as number[][]
    console.log(`  [${g.direction}] tile x=${tc[0][0].toFixed(3)} y:${tc.map((p) => p[1].toFixed(3)).join(' ')} z:${tc.map((p) => p[2].toFixed(3)).join(' ')}`)
    const sc = g.side_curve.curve_points as number[][]
    console.log(`       side x:${sc.map((p) => p[0].toFixed(3)).join(' ')} y:${sc.map((p) => p[1].toFixed(3)).join(' ')} z:${sc.map((p) => p[2].toFixed(3)).join(' ')}`)
    // 与剖面逐点比（对齐尾端：tile 末点 = 脊）
    const n = Math.min(tc.length, rp.length)
    const cmp: string[] = []
    for (let i = 1; i <= n; i++) {
      const a = tc[tc.length - i]
      const q = rp[rp.length - i]
      const dy = g.direction === 'X' ? a[1] - q.y : a[0] - q.x
      const dz = a[2] - q.z
      cmp.push(`${i}: dy=${(dy / dk).toFixed(3)} dz=${(dz / dk).toFixed(3)}`)
    }
    console.log(`       尾对齐(尾1=脊) ${cmp.join('  ')}`)
  }
}

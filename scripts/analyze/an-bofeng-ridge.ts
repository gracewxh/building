/** bofeng 脊点 / 卷棚过渡点 / x 定位 的逐件特征 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { getFloorGrid } from '../../src/core/spec/floor'
import { normalizeBData } from '../../src/core/spec/bdata'

type P = { x: number; y: number; z: number }
const f = (v: number, n = 3) => (v >= 0 ? '+' : '') + v.toFixed(n)

function all() {
  const out: { tpl: string; rs: number; prof: P[]; bf: any; b: any }[] = []
  for (const file of readdirSync('docs/data/golden-wangban/samples')) {
    const s = JSON.parse(readFileSync(join('docs/data/golden-wangban/samples', file), 'utf8'))
    const call = s.calls?.['dataWangban.getWangbanData']
    if (!call) continue
    for (const rec of call.records) {
      const prof = (rec.args?.[1] ?? []).map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] }))
      for (const it of rec.ret ?? []) if (it.type === 'bofeng') out.push({ tpl: s.template, rs: Number(rec.bdata.roof_style), prof, bf: it, b: rec.bdata })
    }
  }
  const j = JSON.parse(readFileSync('D:/tmp/wb-shan.json', 'utf8'))
  for (const c of j.cases) {
    const it = (c.items ?? []).find((x: { type: string }) => x.type === 'bofeng')
    if (it) out.push({ tpl: `S:${c.template}:${c.tag}`, rs: Number(c.bdata.roof_style), prof: c.prof.map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] })), bf: it, b: c.bdata })
  }
  return out
}

const seen = new Set<string>()
for (const c of all()) {
  const key = c.tpl
  const v: number[][] = c.bf.ridgeCurveVerts
  if (!v?.length) continue
  if (seen.has(key)) continue
  seen.add(key)
  const dk = c.b.DK
  const n = c.prof.length
  const g = getFloorGrid(normalizeBData(c.b))
  const A = c.prof[n - 2]
  const B = c.prof[n - 1]
  const tan = Math.abs((B.z - A.z) / (B.y - A.y))
  const cos = 1 / Math.hypot(1, tan)
  const last = v[v.length - 1]
  const extra = v.length - (n + 1)
  console.log(
    `${key.slice(0, 16).padEnd(17)} rs=${c.rs} n=${n} v=${v.length} extra=${extra} tan=${f(tan)} cos=${f(cos)} ` +
      `x0=${f(v[0][0])} halfX=${f(g.halfX)} Δx/DK=${f((v[0][0] - g.halfX) / dk)} profX=${f(B.x)} ` +
      `脊Δz/DK=${f((last[2] - B.z) / dk)} 脊y=${f(last[1])} ` +
      (extra > 0 ? `预点=${v[n]?.map((q) => f(q)).join(',')} y末=${f(B.y)}` : ''),
  )
}

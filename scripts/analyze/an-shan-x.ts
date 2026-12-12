/** 山面收头：柱网半宽 vs 各类件 x / 底标高的对照 */
import { readFileSync } from 'node:fs'
import { getFloorGrid } from '../../src/core/spec/floor'
import { normalizeBData } from '../../src/core/spec/bdata'

const j = JSON.parse(readFileSync('D:/tmp/wb-shan.json', 'utf8'))
const f = (v: number, n = 4) => v.toFixed(n)

for (const c of j.cases.filter((x: { tag: string }) => x.tag === 'base')) {
  const b = normalizeBData(c.bdata)
  const g = getFloorGrid(b)
  console.log(`\n### ${c.template}  halfX=${f(g.halfX)} halfY=${f(g.halfY)} DK=${f(b.DK)}`)
  console.log(
    '  bdata: ' +
      ['pillar_height', 'platform_height', 'pillar_diameter', 'dg_height', 'dg_extend', 'use_dg',
        'use_smallfang', 'use_pingbanfang', 'use_flyrafter', 'rafter_count', 'y_1', 'y_2', 'y_3']
        .map((k) => `${k}=${(c.bdata as Record<string, unknown>)[k]}`)
        .join(' '),
  )
  for (const it of c.items) {
    const x = (it.verts ?? it.ridgeCurveVerts ?? [])[0]?.[0]
    const first = (it.verts ?? it.ridgeCurveVerts ?? [])[0] ?? []
    console.log(
      `  [${it.type}] x=${x !== undefined ? f(x) : '—'}  Δx/DK=${x !== undefined ? f((x - g.halfX) / b.DK) : '—'}` +
        (it.type === 'xiangyanban' ? `  zbot=${f(it.verts[4][2])} Δbot/DK=${f((c.prof[0][2] - it.verts[4][2]) / b.DK)}` : '') +
        (it.type === 'shanwall' ? `  zbot=${f(it.verts[7]?.[2])} x=${f(it.verts[0][0])} tile_base=${f(it.tile_base)}` : '') +
        (it.type === 'bofeng' ? `  h=${f(it.bofengHeight / b.DK, 3)}DK ext=${f(it.bofengExt / b.DK, 3)}DK v0=(${first.map((v: number) => f(v)).join(',')})` : ''),
    )
  }
}

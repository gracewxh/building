import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const DIR = 'docs/data/golden-wangban/samples'
for (const f of readdirSync(DIR)) {
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const call = s.calls?.['dataWangban.getWangbanData']
  if (!call) continue
  for (const rec of call.records) {
    for (const it of rec.ret ?? []) {
      if (it.type !== 'xiangyanban' && it.type !== 'shanwall') continue
      const b = rec.bdata
      const dk = b.DK
      const prof = (rec.args?.[1] ?? []).map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] }))
      const v = it.verts as number[][]
      const n = prof.length
      const zbot = it.type === 'xiangyanban' ? v[n][2] : v[n + 3]?.[2]
      console.log(
        `\n## ${s.template} ${it.type} rs=${b.roof_style} DK=${dk.toFixed(3)} use_dg=${b.use_dg} use_smallfang=${b.use_smallfang} use_pingbanfang=${b.use_pingbanfang} use_flyrafter=${b.use_flyrafter}`,
      )
      console.log(`  bdata: ph=${b.pillar_height.toFixed(3)} plat=${b.platform_height.toFixed(3)} dgh=${(+b.dg_height).toFixed(4)} pd=${b.pillar_diameter.toFixed(3)} y1=${b.y_1.toFixed(3)} y2=${b.y_2.toFixed(3)} y3=${(+b.y_3||0).toFixed(3)} yr=${b.y_rooms} rc=${b.rafter_count} shoushan=${(+b.shoushan||0).toFixed(3)}`)
      console.log(`  prof: ${prof.map((p: { y: number; z: number }) => `(${p.y.toFixed(3)},${p.z.toFixed(3)})`).join(' ')}`)
      console.log(`  verts: ${v.map((p: number[]) => `(${p[1].toFixed(3)},${p[2].toFixed(3)})`).join(' ')}`)
      console.log(`  H=(prof0.z - zbot)/DK=${((prof[0].z - zbot) / dk).toFixed(4)}  zbot=${zbot.toFixed(4)}`)
      if (it.type === 'shanwall') console.log(`  tile_base=${it.tile_base} bottom=${JSON.stringify(it.bottom)}`)
    }
  }
}

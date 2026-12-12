/** bofeng 回归：ridgeCurveVerts / pCut / cutPoint 与剖面、bData 的关系 */
import { readFileSync } from 'node:fs'

const j = JSON.parse(readFileSync(process.env.F ?? 'D:/tmp/wb-shan.json', 'utf8'))
const f3 = (v: number) => (v >= 0 ? ' ' : '') + v.toFixed(4)

for (const c of j.cases) {
  const bf = (c.items ?? []).find((x: { type: string }) => x.type === 'bofeng')
  if (!bf) continue
  const b = c.bdata
  const dk = b.DK
  console.log(`\n### ${c.template} ${c.tag}  rs=${b.roof_style} DK=${dk.toFixed(4)} ph=${(b.pillar_height ?? 0).toFixed(3)} plat=${(b.platform_height ?? 0).toFixed(3)} rh=${(b.roof_height ?? 0).toFixed(3)}`)
  console.log('  prof: ' + c.prof.map((p: number[]) => `(${f3(p[0])},${f3(p[1])},${f3(p[2])})`).join(' '))
  const rv: number[][] = bf.ridgeCurveVerts
  console.log('  verts: ' + rv.map((p) => `(${f3(p[0])},${f3(p[1])},${f3(p[2])})`).join(' '))
  console.log(`  h=${(bf.bofengHeight / dk).toFixed(3)}DK ext=${(bf.bofengExt / dk).toFixed(3)}DK w=${(bf.bofengWidth / dk).toFixed(3)}DK cbr=${bf.cornerBeamRafter} pos=${bf.position}`)
  console.log(`  pCut=(${f3(bf.pCut[0])},${f3(bf.pCut[1])},${f3(bf.pCut[2])}) cutdir=${JSON.stringify(bf.cutdir)} cutPoint=(${f3(bf.cutPoint[0])},${f3(bf.cutPoint[1])},${f3(bf.cutPoint[2])})`)
}

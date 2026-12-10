import { DEFAULT_BDATA, getFloorGrid, getPillarData, getPurlinPos, roofOrigin } from '../../src/core/spec/index'

for (const use_hallway of [false, true]) {
  const b = { ...DEFAULT_BDATA, roof_style: 3, use_hallway }
  const g = getFloorGrid(b)
  const items = getPillarData(b, g.netX, g.netY).filter((i) => i.type === 'pillar' && i.dimensions[2] > 0)
  const o = roofOrigin(b)
  const tops = items.map((i) => ({ id: i.pillarID, top: +(i.location[2] + i.dimensions[2]).toFixed(3), h: +i.dimensions[2].toFixed(3) }))
  const eave = tops.find((t) => t.id?.split('/')[1] === '0')
  const jin = tops.find((t) => t.id === '1/1')
  const purlins = getPurlinPos(b).map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(3), z: +p.z.toFixed(2) }))
  const uniqY = [...new Set(purlins.map((p) => p.y))].sort((a, c) => a - c)
  console.log(`use_hallway=${use_hallway} roofOrigin=${o.toFixed(3)}`)
  console.log('  檐柱', eave, '金柱', jin)
  console.log('  柱顶(世界) 檐=', (b.platform_height + (eave?.h ?? 0)).toFixed(3), '金=', (b.platform_height + (jin?.h ?? 0)).toFixed(3))
  console.log('  檩位(相对 origin) y =', uniqY.map((v) => (o + v).toFixed(3)).join(' / '))
}

import { DEFAULT_BDATA, getPurlinPos, getRafterData } from '../../src/core/spec'
for (const rs of [3, 2, 1, 6]) {
  const b = { ...DEFAULT_BDATA, roof_style: rs }
  const pts = getPurlinPos(b)
  const items = getRafterData(b, pts)
  console.log(`\n=== rs=${rs} dk=${b.DK.toFixed(4)} pts=${pts.map((p) => `(${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)})`).join(' ')}`)
  console.log('  件数', items.length, '类型', [...new Set(items.map((i) => i.type))].join(','))
  for (const it of items) {
    if (!['jiaoliang', 'youqiang', 'rafter_tympanum', 'rafter_curve'].includes(it.type)) continue
    const [rx, ry, rz] = it.rotation
    const L = it.dimensions[0]
    const ax = [Math.cos(ry) * Math.cos(rz), Math.cos(ry) * Math.sin(rz), -Math.sin(ry)]
    const c = it.location
    const p0 = c.map((v, i) => +(v - (L / 2) * ax[i]).toFixed(3))
    const p1 = c.map((v, i) => +(v + (L / 2) * ax[i]).toFixed(3))
    console.log(
      `  ${it.type.padEnd(16)} L=${L.toFixed(3)} loc=${c.map((v) => v.toFixed(3))} ` +
        `端=${JSON.stringify(p0)}→${JSON.stringify(p1)} arr=${it.array ? it.array.count : '-'}`,
    )
  }
}

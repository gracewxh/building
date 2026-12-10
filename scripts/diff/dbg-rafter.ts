import { DEFAULT_BDATA, getPurlinPos, getRafterData } from '../../src/core/spec'
const b = DEFAULT_BDATA
const pts = getPurlinPos(b)
const items = getRafterData(b, pts)
console.log('pts:', pts.map(p => [p.x, p.y, p.z].map(v => +v.toFixed(3))))
for (const it of items) {
  const [rx, ry, rz] = it.rotation
  const L = it.dimensions[0]
  const ax = [Math.cos(ry)*Math.cos(rz), Math.cos(ry)*Math.sin(rz), -Math.sin(ry)]
  const c = it.location
  const y0 = +(c[1] - L/2*ax[1]).toFixed(3), y1 = +(c[1] + L/2*ax[1]).toFixed(3)
  const z0 = +(c[2] - L/2*ax[2]).toFixed(3), z1 = +(c[2] + L/2*ax[2]).toFixed(3)
  console.log(`${it.type.padEnd(11)} L=${L.toFixed(3)} x0=${c[0].toFixed(3)} n=${it.array?.count??1} step=${(it.array?Math.abs(it.array.offset[1]):0).toFixed(4)} y=[${y0},${y1}] z=[${z0},${z1}] rot=${it.rotation.map(v=>+v.toFixed(3))}`)
}

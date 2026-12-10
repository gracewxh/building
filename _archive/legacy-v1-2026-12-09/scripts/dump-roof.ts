import { DEFAULT_PARAMS, computeModulus } from '../src/core/modulus.ts'
import { compileRoof, roofSurface } from '../src/core/roof.ts'
const p = { ...DEFAULT_PARAMS }
const m = computeModulus(p)
const prof = compileRoof(p, m)
console.log('eaveHalfX/Z', m.eaveHalfX, m.eaveHalfZ, 'xLimit', prof.xLimit, 'shanhuaX', prof.shanhuaX, 'shanhuaY', prof.shanhuaY.toFixed(3))
console.log('pts', prof.pts.map(q => `(${q.d.toFixed(2)},${q.y.toFixed(2)})`).join(' '))
console.log('ridgeHalf', prof.ridgeHalf, 'hip', prof.hip, 'endSteepen', prof.endSteepen)
// ASCII map: x horizontal (-xLim..xLim), z vertical (+z 上)
const NX = 40, NZ = 18
const xLim = prof.xLimit, zLim = m.eaveHalfZ
let out = ''
for (let j = 0; j < NZ; j++) {
  const z = zLim - (2 * zLim * j) / (NZ - 1)
  let line = ''
  for (let i = 0; i < NX; i++) {
    const x = -xLim + (2 * xLim * i) / (NX - 1)
    const s = roofSurface(p, m, prof, x, z)
    line += s.inside ? String.fromCharCode(48 + Math.min(9, Math.max(0, Math.round((s.y - m.eaveEdgeY) / 0.4)))) : '.'
  }
  out += line + '\n'
}
console.log(out)

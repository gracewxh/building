/** 校验渲染层的线段几何：长度是否等于 dimensions[0]、集合在 y→−y / x→−x 下是否对称 */
import { DEFAULT_BDATA, getPurlinPos, getRafterData } from '../../src/core/spec'
const b = DEFAULT_BDATA
const items = getRafterData(b, getPurlinPos(b))
const up = (x: number, y: number, z: number) => [x, z, y]
type Seg = { t: string; p: [number, number, number][]; L: number }
const segs: Seg[] = []
for (const it of items) {
  const [rx, ry, rz] = it.rotation
  const L = it.dimensions[0]
  const ax = [Math.cos(ry) * Math.cos(rz), Math.cos(ry) * Math.sin(rz), -Math.sin(ry)]
  const c = it.location
  const n = it.array?.count ?? 1
  const dx = it.array ? Math.abs(it.array.offset[1]) : 0
  const mx = it.mirror_axis?.[0] ?? false
  const my = it.mirror_axis?.[1] ?? false
  for (let k = 0; k < n; k++) {
    const x0 = c[0] + k * dx
    for (const sx of mx ? [1, -1] : [1])
      for (const sy of my ? [1, -1] : [1]) {
        const mid = [x0 * sx, c[1] * sy, c[2]]
        const half = [(L / 2) * ax[0] * sx, (L / 2) * ax[1] * sy, (L / 2) * ax[2]]
        segs.push({
          t: it.type,
          L,
          p: [
            up(mid[0] - half[0], mid[1] - half[1], mid[2] - half[2]) as [number, number, number],
            up(mid[0] + half[0], mid[1] + half[1], mid[2] + half[2]) as [number, number, number],
          ],
        })
      }
  }
}
let badLen = 0
for (const s of segs) {
  const d = Math.hypot(s.p[1][0] - s.p[0][0], s.p[1][1] - s.p[0][1], s.p[1][2] - s.p[0][2])
  if (Math.abs(d - s.L) > 1e-9) badLen++
}
console.log('线段数 =', segs.length, ' 长度不等于 dimensions[0] 的 =', badLen)
// 对称性：每条线段都能找到镜像（x→−x）
let noMirrorX = 0
const key = (p: number[][]) => p.map((v) => v.map((q) => q.toFixed(6)).join(',')).sort().join('|')
const set = new Set(segs.map((s) => key(s.p)))
for (const s of segs) {
  const m = s.p.map((v) => [-v[0], v[1], v[2]])
  if (!set.has(key(m))) noMirrorX++
}
console.log('缺 X 镜像的线段 =', noMirrorX)
// 各类件的 z 范围
for (const t of new Set(segs.map((s) => s.t))) {
  const zs = segs.filter((s) => s.t === t).flatMap((s) => s.p.map((v) => v[1]))
  console.log(`  ${t.padEnd(11)} 段数=${segs.filter((s) => s.t === t).length}  z ∈ [${Math.min(...zs).toFixed(3)}, ${Math.max(...zs).toFixed(3)}]`)
}

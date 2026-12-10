/** 复算渲染层的世界线段，找出越界/超长的 */
import { DEFAULT_BDATA, getPurlinPos, getRafterData } from '../../src/core/spec'
const b = { ...DEFAULT_BDATA, roof_style: 1 }
const items = getRafterData(b, getPurlinPos(b))
const up = (x: number, y: number, z: number) => [x, z, y] as [number, number, number]
type Seg = { t: string; a: [number, number, number]; b2: [number, number, number]; L: number; L0: number }
const segs: Seg[] = []
for (const it of items) {
  const [rx, ry, rz] = it.rotation
  const L = it.dimensions[0]
  const ax = [Math.cos(ry) * Math.cos(rz), Math.cos(ry) * Math.sin(rz), -Math.sin(ry)]
  const ay = [-Math.sin(rz), Math.cos(rz), 0]
  const c = it.location
  const mx = it.mirror_axis?.[0] ?? false
  const my = it.mirror_axis?.[1] ?? false
  const off = it.array?.offset ?? [0, 0, 0]
  const useY = Math.abs(off[1]) >= Math.abs(off[0])
  const axis = useY ? ay : ax
  const stepLen = useY ? off[1] : off[0]
  const n = it.array?.count ?? 1
  for (let k = 0; k < n; k++) {
    const shift = [k * stepLen * axis[0], k * stepLen * axis[1], k * stepLen * axis[2]]
    for (const sx of mx ? [1, -1] : [1])
      for (const sy of my ? [1, -1] : [1]) {
        if (it.curve_points?.length) continue
        const mid = [c[0] * sx, c[1] * sy, c[2]]
        const half = [(L / 2) * ax[0] * sx, (L / 2) * ax[1] * sy, (L / 2) * ax[2]]
        const p0 = up(
          mid[0] + shift[0] * sx - half[0],
          mid[1] + shift[1] * sy - half[1],
          mid[2] + shift[2] - half[2],
        )
        const p1 = up(
          mid[0] + shift[0] * sx + half[0],
          mid[1] + shift[1] * sy + half[1],
          mid[2] + shift[2] + half[2],
        )
        segs.push({ t: it.type, a: p0, b2: p1, L: Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), L0: L })
      }
  }
}
console.log('线段', segs.length)
const bad = segs.filter((s) => Math.abs(s.L - s.L0) > 1e-9 || Math.abs(s.a[0]) > 12 || Math.abs(s.a[2]) > 12)
console.log('异常', bad.length)
for (const s of bad.slice(0, 10))
  console.log(`  ${s.t} L=${s.L.toFixed(3)} vs ${s.L0.toFixed(3)}  ${JSON.stringify(s.a.map((v) => +v.toFixed(2)))}→${JSON.stringify(s.b2.map((v) => +v.toFixed(2)))}`)
// 各类件的世界包围盒
for (const t of [...new Set(segs.map((s) => s.t))]) {
  const ss = segs.filter((s) => s.t === t)
  const xs = ss.flatMap((s) => [s.a[0], s.b2[0]])
  const zs = ss.flatMap((s) => [s.a[2], s.b2[2]])
  const ys = ss.flatMap((s) => [s.a[1], s.b2[1]])
  console.log(
    `  ${t.padEnd(16)} n=${String(ss.length).padStart(3)} x∈[${Math.min(...xs).toFixed(2)},${Math.max(...xs).toFixed(2)}] y∈[${Math.min(...ys).toFixed(2)},${Math.max(...ys).toFixed(2)}] z∈[${Math.min(...zs).toFixed(2)},${Math.max(...zs).toFixed(2)}]`,
  )
}

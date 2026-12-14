/**
 * 博缝板「边缘轮廓」探针 —— 真值 glb 的上/下缘 + 两端造型。
 *
 *   npx tsx scripts/analyze/probe-bofeng-edge.ts <glb> [dz]
 *
 * 只取 +x 山面（x > 0.7·maxX）与 +y 半坡（y > 0），把 glb 顶点按进深 y 分箱，
 * 打印每个箱的 z 上下缘、x 厚度范围 —— 竖切 / 45° 斜切 / 卷边都能从边缘斜率看出。
 * 坐标：glTF `(gx, gy, gz)` → 项目 `x = gx`、`y = -gz`、`z = gy - dz`。
 */
import { readGlbPositions } from './glb-read'

const f = (v: number) => v.toFixed(4)
const glb = process.argv[2]
const dz = Number(process.argv[3] ?? 5.455)
const bins = Number(process.argv[4] ?? 40)

const raw = readGlbPositions(glb)
const P = raw.map((p) => [p[0], -p[2], p[1] - dz] as [number, number, number])
const xmax = Math.max(...P.map((p) => Math.abs(p[0])))
const ymax = Math.max(...P.map((p) => p[1]))
console.log(`顶点 ${P.length}  |x|max ${f(xmax)}  y max ${f(ymax)}`)

// 一个山面 + 一个坡向
const one = P.filter((p) => p[0] > 0.7 * xmax && p[1] > 1e-6)
console.log(`单面单坡 ${one.length} 顶点  x[${f(Math.min(...one.map((p) => p[0])))} ${f(Math.max(...one.map((p) => p[0])))}]`)
console.log(`                       y[${f(Math.min(...one.map((p) => p[1])))} ${f(Math.max(...one.map((p) => p[1])))}]`)
console.log(`                       z[${f(Math.min(...one.map((p) => p[2])))} ${f(Math.max(...one.map((p) => p[2])))}]`)

const y0 = Math.min(...one.map((p) => p[1]))
const y1 = Math.max(...one.map((p) => p[1]))
console.log('\n     y       z上      z下     高       x内      x外     n')
for (let i = 0; i < bins; i++) {
  const a = y0 + ((y1 - y0) * i) / bins
  const b = y0 + ((y1 - y0) * (i + 1)) / bins
  const sel = one.filter((p) => p[1] >= a && p[1] < b)
  if (!sel.length) {
    console.log(`${f((a + b) / 2).padStart(9)}   ——`)
    continue
  }
  const zt = Math.max(...sel.map((p) => p[2]))
  const zb = Math.min(...sel.map((p) => p[2]))
  console.log(
    `${f((a + b) / 2).padStart(9)} ${f(zt).padStart(8)} ${f(zb).padStart(8)} ${f(zt - zb).padStart(7)} ` +
      `${f(Math.min(...sel.map((p) => p[0]))).padStart(8)} ${f(Math.max(...sel.map((p) => p[0]))).padStart(8)} ${String(sel.length).padStart(5)}`,
  )
}

// 两端：按 y 排序取最靠内 / 最靠外的若干点，看端面怎么收
for (const [name, key, sign] of [
  ['脊端（y 最小）', 1, 1],
  ['檐口端（y 最大）', 1, -1],
] as Array<[string, number, number]>) {
  const s = [...one].sort((p, q) => sign * (p[key] - q[key])).slice(0, 40)
  const ys = s.map((p) => p[1])
  console.log(`\n${name}：前 40 点 y∈[${f(Math.min(...ys))}, ${f(Math.max(...ys))}]`)
  for (const p of s.filter((_, i) => i % 3 === 0)) {
    console.log(`   (${f(p[0])}, ${f(p[1])}, ${f(p[2])})`)
  }
}

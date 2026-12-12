/** bofeng 曲线点 = 剖面点沿上法向偏移 d？逐模板求 d 与脊点特例 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

type P = { x: number; y: number; z: number }
const f = (v: number, n = 4) => v.toFixed(n)

function caseList() {
  const out: { tpl: string; prof: P[]; bf: Record<string, number | number[][]> ; b: Record<string, number> }[] = []
  for (const dir of ['docs/data/golden-wangban/samples']) {
    for (const file of readdirSync(dir)) {
      const s = JSON.parse(readFileSync(join(dir, file), 'utf8'))
      const call = s.calls?.['dataWangban.getWangbanData']
      if (!call) continue
      for (const rec of call.records) {
        const prof = (rec.args?.[1] ?? []).map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] }))
        for (const it of rec.ret ?? []) if (it.type === 'bofeng') out.push({ tpl: s.template, prof, bf: it, b: rec.bdata })
      }
    }
  }
  const j = JSON.parse(readFileSync('D:/tmp/wb-shan.json', 'utf8'))
  for (const c of j.cases) {
    const it = (c.items ?? []).find((x: { type: string }) => x.type === 'bofeng')
    if (it) out.push({ tpl: `synth:${c.template}:${c.tag}`, prof: c.prof.map((a: number[]) => ({ x: a[0], y: a[1], z: a[2] })), bf: it, b: c.bdata })
  }
  return out
}

const nrm = (A: P, B: P) => {
  const dy = B.y - A.y
  const dz = B.z - A.z
  const L = Math.hypot(dy, dz)
  const u = [dy / L, dz / L]
  return [u[1], -u[0]] as [number, number]
}

for (const c of caseList()) {
  const verts = c.bf.ridgeCurveVerts as number[][]
  if (!verts?.length) continue
  const dk = c.b.DK
  const n = c.prof.length
  // 试两种对齐：verts[1..] 对 prof[0..] ；取中位 d
  const ds: number[] = []
  for (let i = 0; i < n; i++) {
    const p = verts[i + 1]
    if (!p) continue
    if (i === n - 1) continue // 脊点单独看
    const A = c.prof[i]
    const B = c.prof[i + 1]
    const [ny, nz] = nrm(A, B)
    const d = ((p[1] - A.y) * ny + (p[2] - A.z) * nz) / (ny * ny + nz * nz)
    ds.push(d / dk)
  }
  const sorted = [...ds].sort((a, b) => a - b)
  const med = sorted[Math.floor(sorted.length / 2)] ?? NaN
  const spread = sorted.length ? sorted[sorted.length - 1] - sorted[0] : NaN
  // 脊点
  const last = verts[verts.length - 1]
  const rid = c.prof[n - 1]
  console.log(
    `${(c.tpl + '          ').slice(0, 20)} n=${n} v=${verts.length} d=${f(med, 4)}DK spread=${f(spread, 4)} ` +
      `脊Δ=(${f(last[1] - rid.y)},${f(last[2] - rid.z)}) /DK=(${f((last[1] - rid.y) / dk, 2)},${f((last[2] - rid.z) / dk, 2)}) ` +
      `v0=(${verts[0].map((v) => f(v)).join(',')})`,
  )
}

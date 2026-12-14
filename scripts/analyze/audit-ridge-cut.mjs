/**
 * `ridge.cut`（交汇处切齐的脊件）逐三角形绕向审计：
 * 几何法向 (v1−v0)×(v2−v0) 与顶点法线是否同向；反向的面在 DoubleSide 下会发暗。
 * 期望：每个带切割面的脊件 `flip = 0`。
 *
 *   node scripts/analyze/audit-ridge-cut.mjs [预设名片段]
 */
import puppeteer from 'puppeteer-core'

const preset = process.argv[2] ?? '七间重檐歇山'
const URL = process.env.SCENE_URL ?? 'http://127.0.0.1:5178/'
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

const b = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--no-sandbox',
    `--user-data-dir=${process.env.TEMP ?? '.'}/wb-shot-bf`,
  ],
  defaultViewport: { width: 800, height: 600 },
})
const page = await b.newPage()
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)))
const wait = (ms = 1000) => new Promise((r) => setTimeout(r, ms))
await page.goto(URL, { waitUntil: 'domcontentloaded' })
await wait(1500)
for (let i = 0; i < 60; i++) {
  await wait(500)
  const n = await page.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 100) break
}
await page.evaluate((p) => {
  const s = document.querySelector('select')
  const o = [...s.options].find((o) => (o.textContent ?? '').includes(p))
  s.value = o.value
  s.dispatchEvent(new Event('change', { bubbles: true }))
}, preset)
await wait(2500)
for (let i = 0; i < 40; i++) {
  const n = await page.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 400) break
  await wait(500)
}

const rows = await page.evaluate(() => {
  const out = []
  window.__aca.scene.updateMatrixWorld(true)
  window.__aca.scene.traverse((o) => {
    if (!o.isMesh || o.name !== 'ridge.cut') return
    const g = o.geometry
    const P = g.getAttribute('position')
    const N = g.getAttribute('normal')
    if (!P || !N) return
    const idx = g.getIndex()
    const tri = idx ? idx.count / 3 : P.count / 3
    const at = (k) => (idx ? idx.getX(k) : k)
    let same = 0
    let flip = 0
    let flat = 0
    for (let t = 0; t < tri; t++) {
      const a = at(t * 3)
      const b0 = at(t * 3 + 1)
      const c = at(t * 3 + 2)
      const ax = P.getX(a)
      const ay = P.getY(a)
      const az = P.getZ(a)
      const bx = P.getX(b0) - ax
      const by = P.getY(b0) - ay
      const bz = P.getZ(b0) - az
      const cx = P.getX(c) - ax
      const cy = P.getY(c) - ay
      const cz = P.getZ(c) - az
      const gx = by * cz - bz * cy
      const gy = bz * cx - bx * cz
      const gz = bx * cy - by * cx
      if (Math.hypot(gx, gy, gz) < 1e-12) {
        flat++
        continue
      }
      let nx = 0
      let ny = 0
      let nz = 0
      for (const i of [a, b0, c]) {
        nx += N.getX(i)
        ny += N.getY(i)
        nz += N.getZ(i)
      }
      if (gx * nx + gy * ny + gz * nz < 0) flip++
      else same++
    }
    out.push({ mesh: o.uuid.slice(0, 6), tri, same, flip, flat })
  })
  return out
})
const total = rows.reduce((s, r) => s + r.flip, 0)
console.log('预设', preset, 'ridge.cut 网格数', rows.length, '总反向', total)
for (const r of rows) {
  console.log(`  ${r.mesh} tri=${r.tri} same=${r.same} flip=${r.flip} thin=${r.flat}`)
}
if (total !== 0) process.exitCode = 1
await b.close()

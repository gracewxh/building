/**
 * 绕向 / 法线一致性审计：几何首面 (v1−v0)×(v2−v0) 与顶点法线同向？
 * 反向 = `DoubleSide` 下法线被翻两次 → 发暗（docs/63 §14.2）。
 *
 *   node scripts/analyze/probe-winding.mjs [屋顶形式]
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox', `--user-data-dir=${process.env.TEMP}/wb-shot-bf`],
  defaultViewport: { width: 800, height: 600 },
})
const page = await b.newPage()
await page.goto('http://127.0.0.1:5188/', { waitUntil: 'domcontentloaded' })
const wait = (ms = 1000) => new Promise((r) => setTimeout(r, ms))
await wait(1500)
for (let i = 0; i < 60; i++) {
  await wait(500)
  const n = await page.evaluate(() => { let c = 0; window.__aca?.scene?.traverse((o) => o.isMesh && c++); return c })
  if (n > 100) break
}
await page.evaluate(() => {
  const s = document.querySelector('select')
  const o = [...s.options].find((o) => (o.textContent ?? '').includes('单体建筑'))
  s.value = o.value
  s.dispatchEvent(new Event('change', { bubbles: true }))
})
await wait(1200)
await page.evaluate((r) => {
  const ss = [...document.querySelectorAll('select')]
  const t = ss.find((s) => [...s.options].some((o) => o.textContent?.trim() === '悬山'))
  const o = [...t.options].find((o) => o.textContent?.trim() === r)
  t.value = o.value
  t.dispatchEvent(new Event('change', { bubbles: true }))
}, roof)
await wait(2500)

const res = await page.evaluate(() => {
  const sc = window.__aca.scene
  const out = []
  sc.traverse((o) => {
    if (!o.isMesh) return
    if (!/^(tile|ridge|wangban|corner)/.test(o.name)) return
    const g = o.geometry
    const pos = g.getAttribute('position')
    const nr = g.getAttribute('normal')
    if (!pos || !nr) return
    const idx = g.getIndex()
    let agree = 0
    let disagree = 0
    const tris = Math.min(60, Math.floor((idx ? idx.count : pos.count) / 3))
    for (let t = 0; t < tris; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
      const ax = pos.getX(i1) - pos.getX(i0), ay = pos.getY(i1) - pos.getY(i0), az = pos.getZ(i1) - pos.getZ(i0)
      const bx = pos.getX(i2) - pos.getX(i0), by = pos.getY(i2) - pos.getY(i0), bz = pos.getZ(i2) - pos.getZ(i0)
      const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx
      const nx = nr.getX(i0) + nr.getX(i1) + nr.getX(i2)
      const ny = nr.getY(i0) + nr.getY(i1) + nr.getY(i2)
      const nz = nr.getZ(i0) + nr.getZ(i1) + nr.getZ(i2)
      if (cx * nx + cy * ny + cz * nz >= 0) agree++
      else disagree++
    }
    const side = o.material?.side
    const inst = o.isInstancedMesh ? o.count : 0
    out.push({ name: o.name, tris, agree, disagree, side, inst })
  })
  return out
})
for (const r of res) if (r.disagree > 0) console.log(JSON.stringify(r))
console.log('total meshes', res.length, 'flipped', res.filter((r) => r.disagree > 0).length)
await b.close()

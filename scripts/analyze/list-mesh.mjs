/** 列场景里所有网格名（看命名规则用）：node scripts/analyze/list-mesh.mjs [屋顶形式] */
import puppeteer from 'puppeteer-core'
const roof = process.argv[2] ?? '悬山'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox', `--user-data-dir=${process.env.TEMP ?? '.'}/wb-shot-bf`],
  defaultViewport: { width: 800, height: 600 },
})
const page = await b.newPage()
await page.goto('http://127.0.0.1:5188/', { waitUntil: 'domcontentloaded' })
const wait = (ms = 1000) => new Promise((r) => setTimeout(r, ms))
await wait(1500)
for (let i = 0; i < 60; i++) {
  await wait(500)
  const n = await page.evaluate(() => (window.__aca?.scene ? (() => { let c = 0; window.__aca.scene.traverse((o) => o.isMesh && c++); return c })() : 0))
  if (n > 100) break
}
await page.evaluate(() => {
  const sel = document.querySelector('select')
  const opt = [...sel.options].find((o) => (o.textContent ?? '').includes('单体建筑'))
  sel.value = opt.value
  sel.dispatchEvent(new Event('change', { bubbles: true }))
})
await wait(1200)
await page.evaluate((r) => {
  const sels = [...document.querySelectorAll('select')]
  const t = sels.find((s) => [...s.options].some((o) => o.textContent?.trim() === '悬山'))
  const o = [...t.options].find((o) => o.textContent?.trim() === r)
  t.value = o.value
  t.dispatchEvent(new Event('change', { bubbles: true }))
}, roof)
await wait(2500)
const names = await page.evaluate(() => {
  const m = {}
  window.__aca.scene.traverse((o) => {
    if (!o.isMesh) return
    m[o.name] = (m[o.name] ?? 0) + 1
  })
  return m
})
for (const [k, v] of Object.entries(names).sort()) console.log(String(v).padStart(4), k)
await b.close()

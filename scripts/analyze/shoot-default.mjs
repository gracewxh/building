/**
 * 默认相机整栋截图（不隐藏任何网格）：`node scripts/analyze/shoot-default.mjs [屋顶形式] [tag]`
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'
const tag = process.argv[3] ?? 'def'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox', `--user-data-dir=${process.env.TEMP ?? '.'}/wb-shot-bf`],
  defaultViewport: { width: 1400, height: 1000 },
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
  const sel = document.querySelector('select')
  const opt = [...sel.options].find((o) => (o.textContent ?? '').includes('单体建筑'))
  sel.value = opt.value
  sel.dispatchEvent(new Event('change', { bubbles: true }))
})
await wait(1200)
await page.evaluate((r) => {
  const sels = [...document.querySelectorAll('select')]
  const t = sels.find((s) => [...s.options].some((o) => o.textContent?.trim() === '悬山'))
  const opt = [...t.options].find((o) => o.textContent?.trim() === r)
  t.value = opt.value
  t.dispatchEvent(new Event('change', { bubbles: true }))
}, roof)
await wait(2500)
await page.screenshot({ path: `D:/tmp/def-${tag}.png`, clip: { x: 0, y: 40, width: 780, height: 740 } })
await b.close()
console.log('ok', `D:/tmp/def-${tag}.png`)

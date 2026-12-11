/** 切换「屋顶形式」下拉并截图：RS=屋顶编号 CAM/TGT/FOV OUT */
import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1500, height: 1000 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
p.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200)) })
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 9000))
const rs = String(process.env.RS || '3')
const ok = await p.evaluate((v) => {
  const sels = [...document.querySelectorAll('select')]
  const el = sels.find((s) => [...s.options].some((o) => o.textContent.trim() === '悬山卷棚'))
  if (!el) return 'no-select'
  const opt = [...el.options].find((o) => o.value === v)
  if (!opt) return 'no-option:' + [...el.options].map((o) => o.value + '=' + o.textContent.trim()).join(',')
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value)
  el.dispatchEvent(new Event('change', { bubbles: true }))
  return 'ok:' + opt.textContent.trim()
}, rs)
console.log('set roof_style', ok)
await new Promise((r) => setTimeout(r, 5000))
const cam = process.env.CAM ? JSON.parse(process.env.CAM) : [13, 9, 17]
const tgt = process.env.TGT ? JSON.parse(process.env.TGT) : [0, 3.4, 0]
await p.evaluate(([pos, tgt, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...pos)
  controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
}, [cam, tgt, Number(process.env.FOV || 42)])
await new Promise((r) => setTimeout(r, 1500))
await p.screenshot({ path: process.env.OUT || `docs/render-rs${rs}.png`, clip: { x: 0, y: 58, width: 1080, height: 900 } })
console.log('->', process.env.OUT || `docs/render-rs${rs}.png`)
await b.close()

/** 霸王拳 / 雀替 角部检查：西南角外视，与额枋同高 */
import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 1000 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 9000))
const setRange = (label, val) => p.evaluate(([label, val]) => {
  const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
  const el = row?.querySelector('input[type=range]'); if (!el) return 'no'
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(val))
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
  return el.value
}, [label, val])
const setSelect = (label, optText) => p.evaluate(([label, optText]) => {
  const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
  const el = row?.querySelector('select'); if (!el) return 'no'
  const opt = [...el.options].find((o) => o.textContent.trim() === optText); if (!opt) return 'no-opt'
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value)
  el.dispatchEvent(new Event('change', { bubbles: true })); return opt.value
}, [label, optText])
const cam = (pos, tgt, fov) => p.evaluate(([pos, tgt, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...pos)
  controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
}, [pos, tgt, fov])
const count = () => p.evaluate(() => {
  const { scene } = window.__aca
  let bwq = 0, queti = 0
  scene.traverse((o) => {
    if (o.name?.startsWith('bwq.')) bwq++
    if (o.name?.startsWith('queti.')) queti++
  })
  return { bwq, queti }
})
await setRange('面阔间数', 3); await setRange('进深间数', 3)
await new Promise((r) => setTimeout(r, 2500))
await setSelect('屋顶形式', '悬山'); await new Promise((r) => setTimeout(r, 2000))
await setSelect('廊', '无'); await new Promise((r) => setTimeout(r, 2500))
console.log('count', JSON.stringify(await count()))
// netX 约 ±6.688/±2.244，netY ±4.576/±1.76；西南角 = (-6.688, -4.576)
await cam([-10.5, 3.9, -8.4], [-6.2, 3.5, -4.3], 30)
await new Promise((r) => setTimeout(r, 1300))
await p.screenshot({ path: 'docs/render-bwq-corner.png', clip: { x: 0, y: 58, width: 1000, height: 900 } })
console.log('-> docs/render-bwq-corner.png')
await b.close()

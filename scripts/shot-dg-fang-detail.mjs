/** 斗栱枋细节：南檐外侧近景（挑檐枋工王云 / 栱垫板火焰宝珠 / 桁坐在枋上） */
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
const setRow = (label, val) => p.evaluate(([label, val]) => {
  const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
  const el = row?.querySelector('select'); if (!el) return 'no-row'
  const opt = [...el.options].find((o) => o.textContent.trim() === String(val))
  if (!opt) return 'no-opt'
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value)
  el.dispatchEvent(new Event('change', { bubbles: true }))
  return opt.value
}, [label, val])
const setRange = (label, val) => p.evaluate(([label, val]) => {
  const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
  const el = row?.querySelector('input[type=range]'); if (!el) return 'no'
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(val))
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
  return el.value
}, [label, val])
if (process.env.K) { await setRange('面阔间数', Number(process.env.K)); await new Promise((r) => setTimeout(r, 2000)) }
if (process.env.STYLE) { await setRow('斗栱做法', process.env.STYLE); await new Promise((r) => setTimeout(r, 2500)) }
// 量出檐口位置，相机贴着南檐外侧
const info = await p.evaluate(() => {
  const { scene } = window.__aca
  let z = -Infinity, y = -Infinity
  scene.traverse((o) => {
    if (!o.name) return
    if (o.name.startsWith('purlin.tiao') || o.name.startsWith('dgf.tiaoyan')) {
      const v = new o.position.constructor(); o.getWorldPosition(v)
      if (v.z < z || z === -Infinity) z = v.z
      if (v.y > y) y = v.y
    }
  })
  return { z, y }
})
const camPos = [Number(process.env.CX || 2.6), info.y - 0.35, info.z - Number(process.env.DIST || 2.4)]
await p.evaluate(([pos, tgt, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...pos)
  controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
}, [camPos, [2.6, info.y - 0.25, info.z + 0.3], Number(process.env.FOV || 26)])
await new Promise((r) => setTimeout(r, 1200))
await p.screenshot({ path: process.env.OUT || 'docs/render-dg-fang-detail.png', clip: { x: 0, y: 58, width: 1000, height: 900 } })
console.log('cam', camPos.map((v) => v.toFixed(2)), 'eave', info)
await b.close()

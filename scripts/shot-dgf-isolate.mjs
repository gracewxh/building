/** 只留斗栱枋 + 桁，看彩画与咬合 */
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
if (process.env.STYLE) { console.log('style', await setRow('斗栱做法', process.env.STYLE)); await new Promise((r) => setTimeout(r, 2500)) }
const res = await p.evaluate(() => {
  const { scene } = window.__aca
  const keepRe = /^(dgf\.|purlin\.)/
  let kept = 0
  const anc = (o) => { let n = o; while (n) { if (n.name && keepRe.test(n.name)) return true; n = n.parent } return false }
  scene.traverse((o) => {
    if (!o.isMesh) return
    if (anc(o)) { kept++ } else { o.visible = false }
  })
  return { kept }
})
console.log('isolate', res)
const info = await p.evaluate(() => {
  const { scene } = window.__aca
  let z = Infinity, y = -Infinity, x = 0
  scene.traverse((o) => {
    if (!o.name || !o.name.startsWith('dgf.tiaoyan')) return
    const v = new o.position.constructor(); o.getWorldPosition(v)
    z = Math.min(z, v.z); y = Math.max(y, v.y)
  })
  return { z, y, x }
})
await p.evaluate(([pos, tgt, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...pos)
  controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
}, [process.env.CAM ? JSON.parse(process.env.CAM) : [2.0, info.y + 0.6, info.z - 4.0], [2.0, info.y - 0.05, info.z + 0.4], Number(process.env.FOV || 22)])
await new Promise((r) => setTimeout(r, 1200))
await p.screenshot({ path: process.env.OUT || 'docs/render-dgf-isolate.png', clip: { x: 0, y: 58, width: 1000, height: 900 } })
console.log('->', process.env.OUT || 'docs/render-dgf-isolate.png', info)
await b.close()

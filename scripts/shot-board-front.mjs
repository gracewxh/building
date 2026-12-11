/** 栱垫板正立面近景（临时补一盏正面光，只为看清彩画） */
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
console.log('style', await setRow('斗栱做法', process.env.STYLE || '一斗三升'))
await new Promise((r) => setTimeout(r, 3500))
const geo = await p.evaluate(() => {
  const { scene } = window.__aca
  const bs = []
  scene.traverse((o) => {
    if (!o.name?.startsWith('dgf.board.')) return
    const v = new o.position.constructor(); o.getWorldPosition(v)
    if (v.z < -3) bs.push([v.x, v.y, v.z])
  })
  const xs = bs.map((v) => v[0]), ys = bs.map((v) => v[1]), zs = bs.map((v) => v[2])
  return { n: bs.length, x0: Math.min(...xs), x1: Math.max(...xs), y: ys[0], z: zs[0] }
})
console.log('boards', JSON.stringify(geo))
const lightOk = await p.evaluate(([cy, cz]) => {
  const { scene } = window.__aca
  // three 的类从已有对象拿：用 scene.children 里的灯的同构造器
  const anyLight = (() => { let f = null; scene.traverse((o) => { if (o.isLight) f = o }); return f })()
  if (!anyLight) return 'no-light'
  const Ctor = anyLight.constructor
  const l = new Ctor(0xffffff, 2.2)
  if (l.isDirectionalLight) l.position.set(0, cy + 2.5, cz - 5)
  else l.position.set(0, cy + 0.6, cz - 2.2)
  if (l.isDirectionalLight) l.target.position.set(0, cy, cz)
  scene.add(l)
  if (l.target) scene.add(l.target)
  return `${Ctor.name}`
}, [geo.y, geo.z])
console.log('light', lightOk)
const camX = Number(process.env.TX || 0)
const dist = Number(process.env.DIST || 4)
await p.evaluate(([x, y, z, dist, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov; camera.updateProjectionMatrix()
  camera.position.set(x, y + 0.02, z - dist)
  controls.target.set(x, y, z); camera.lookAt(x, y, z); controls.update?.()
}, [camX, geo.y, geo.z, dist, Number(process.env.FOV || 26)])
await new Promise((r) => setTimeout(r, 1400))
await p.screenshot({ path: process.env.OUT || 'docs/render-board-front.png', clip: { x: Number(process.env.CX0 || 200), y: Number(process.env.CY0 || 300), width: Number(process.env.CW || 1000), height: Number(process.env.CH || 420) } })
console.log('-> ok')
await b.close()

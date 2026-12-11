/** 斗栱枋正立面隔离图：只留 dgf.*，按包围盒摆相机 */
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
if (process.env.KEEP) {
  console.log('keep', await setRow('廊', process.env.KEEP)); await new Promise((r) => setTimeout(r, 2500))
}
const info = await p.evaluate((mode) => {
  const { scene } = window.__aca
  const keepRe = mode === 'dgf' ? /^dgf\./ : mode === 'all' ? /./ : /^(dgf\.|purlin\.)/
  const ancOf = (re) => (o) => { let n = o; while (n) { if (n.name && re.test(n.name)) return true; n = n.parent } return false }
  const anc = ancOf(keepRe)
  const inDgf = ancOf(/^dgf\./)
  let minY = Infinity, maxY = -Infinity, minZ = Infinity, minX = Infinity, maxX = -Infinity
  scene.traverse((o) => {
    if (!o.isMesh) return
    if (mode !== 'all' && !anc(o)) { o.visible = false; return }
    if (!inDgf(o)) return
    const pos = o.geometry.attributes.position
    const v = new o.position.constructor()
    for (let i = 0; i < pos.count; i += 1) {
      v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(o.matrixWorld)
      if (v.y < minY) minY = v.y
      if (v.y > maxY) maxY = v.y
      if (v.z < minZ) minZ = v.z
      if (v.x < minX) minX = v.x
      if (v.x > maxX) maxX = v.x
    }
  })
  return { minY, maxY, minZ, minX, maxX }
}, process.env.MODE || 'dgf')
console.log('bbox', info)
const cx = 0
const cy = (info.minY + info.maxY) / 2
await p.evaluate(([pos, tgt, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...pos)
  controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
}, [[cx, cy + 0.35, info.minZ - Number(process.env.DIST || 3.2)], [cx, cy, info.minZ + 0.6], Number(process.env.FOV || 28)])
await new Promise((r) => setTimeout(r, 1200))
await p.screenshot({ path: process.env.OUT || 'docs/render-dgf-front.png', clip: { x: 0, y: 58, width: 1000, height: 900 } })
console.log('->', process.env.OUT)
await b.close()

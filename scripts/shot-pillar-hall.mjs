import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1500, height: 1000 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 9000))
const setRange = (label, val) => p.evaluate(([label, val]) => {
  const rows = [...document.querySelectorAll('.row')]
  const row = rows.find((r) => r.querySelector('.k')?.textContent?.trim() === label)
  const el = row?.querySelector('input[type=range]'); if (!el) return 'no:' + label
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(val))
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
  return el.value
}, [label, val])
const setSelect = (label, optText) => p.evaluate(([label, optText]) => {
  const rows = [...document.querySelectorAll('.row')]
  const row = rows.find((r) => r.querySelector('.k')?.textContent?.trim() === label)
  const el = row?.querySelector('select'); if (!el) return 'no:' + label
  const opt = [...el.options].find((o) => o.textContent.trim() === optText); if (!opt) return 'no-opt'
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value)
  el.dispatchEvent(new Event('change', { bubbles: true })); return opt.value
}, [label, optText])
const cam = (pos, tgt, fov) => p.evaluate(([pos, tgt, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...pos)
  controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
}, [pos, tgt, fov])
const shot = async (path) => { await new Promise((r) => setTimeout(r, 1300)); await p.screenshot({ path, clip: { x: 0, y: 58, width: 1060, height: 880 } }); console.log('->', path) }
const hideTiles = () => p.evaluate(() => {
  const { scene } = window.__aca; let n = 0
  scene.traverse((o) => { if (!o.isMesh || !o.material) return
    const m = Array.isArray(o.material) ? o.material[0] : o.material
    const c = m?.color; if (!c) return
    if (c.g > 0.28 && c.g > c.r * 1.6 && c.g > c.b * 1.15) { o.visible = false; n++ } })
  return n
})
await setRange('面阔间数', 5); await setRange('进深间数', 3)
await new Promise((r) => setTimeout(r, 2500))
const jobs = [
  ['悬山', '前廊（南）', 'xuanshan-front', [34, 6.5, 30], [0, 5, 0], 32],
  ['悬山', '前后廊', 'xuanshan-fb', [34, 6.5, 30], [0, 5, 0], 32],
  ['歇山', '前廊（南）', 'xieshan-front', [34, 7.5, 30], [0, 5.5, 0], 32],
  ['庑殿', '周围廊', 'wudian-all', [34, 7.5, 30], [0, 5.5, 0], 32],
]
for (const [roof, hs, tag, pos, tgt, fov] of jobs) {
  await setSelect('屋顶形式', roof); await new Promise((r) => setTimeout(r, 2200))
  await setSelect('廊', hs); await new Promise((r) => setTimeout(r, 2000))
  console.log(roof, hs, 'hidden', await hideTiles())
  await cam(pos, tgt, fov); await shot(`docs/render-pillar-${tag}.png`)
}
await b.close()

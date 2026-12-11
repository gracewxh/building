import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 9000))
const setSel = (i, v) => p.evaluate(([i, v]) => {
  const s = document.querySelectorAll('select')[i]
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, String(v))
  s.dispatchEvent(new Event('change', { bubbles: true }))
}, [i, v])
const cam = (pos, tgt, fov) => p.evaluate(([pos, tgt, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov; camera.updateProjectionMatrix()
  camera.position.set(...pos); controls.target.set(...tgt)
  camera.lookAt(...tgt); controls.update?.()
}, [pos, tgt, fov])
await setSel(0, '七间重檐歇山')
await new Promise((r) => setTimeout(r, 3000))
// 远距侧俯视：看上层歇山山面与排山梁架
await cam([38, 17, -20], [4, 5.5, 0], 38)
await new Promise((r) => setTimeout(r, 1600))
await p.screenshot({ path: process.argv[2], clip: { x: 0, y: 58, width: 1012, height: 830 } })
console.log('->', process.argv[2])
await b.close()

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
  camera.position.set(...pos); controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
}, [pos, tgt, fov])
const shot = async (path) => {
  await new Promise((r) => setTimeout(r, 1500))
  await p.screenshot({ path, clip: { x: 0, y: 58, width: 1012, height: 830 } })
  console.log('->', path)
}

// 三间庑殿带月台：从翼角高空俯视由戗与花架椽交点
await setSel(0, '三间庑殿带月台'); await new Promise((r) => setTimeout(r, 2500))
await cam([12, 16, -12], [4.5, 2.5, -4.5], 42); await shot('docs/render-bisect-wudian.png')

// 歇山：从翼角高空俯视
await setSel(0, 'single'); await new Promise((r) => setTimeout(r, 1200))
await setSel(4, '歇山'); await new Promise((r) => setTimeout(r, 2800))
await cam([12, 16, -12], [0, 2.5, 0], 44); await shot('docs/render-bisect-xieshan.png')

await b.close()

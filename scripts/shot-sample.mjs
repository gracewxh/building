/** 通用取景截图：SAMPLE=<样例名> CAM=[x,y,z] TGT=[x,y,z] FOV OUT */
import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 1000 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 9000))
if (process.env.SAMPLE) {
  const ok = await p.evaluate((name) => {
    const el = document.querySelectorAll('select')[0]
    const opt = [...el.options].find((o) => o.textContent.trim() === name)
    if (!opt) return false
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }, process.env.SAMPLE)
  console.log('sample', ok)
  await new Promise((r) => setTimeout(r, 4500))
}
const cam = process.env.CAM ? JSON.parse(process.env.CAM) : [12, 8, 18]
const tgt = process.env.TGT ? JSON.parse(process.env.TGT) : [0, 3, 0]
await p.evaluate(([pos, tgt, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...pos)
  controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
}, [cam, tgt, Number(process.env.FOV || 42)])
await new Promise((r) => setTimeout(r, 1200))
await p.screenshot({ path: process.env.OUT || 'docs/render-sample.png', clip: { x: 0, y: 58, width: 1000, height: 900 } })
console.log('->', process.env.OUT)
await b.close()

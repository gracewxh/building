import puppeteer from 'puppeteer-core'
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1200, height: 900 },
})
const page = await browser.newPage()
const logs = []
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') logs.push(m.type() + ': ' + m.text()) })
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message))
await page.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2', timeout: 90000 })
await new Promise((r) => setTimeout(r, 8000))

const views = [
  ['front', [0, 6, 26], [0, 5, 0]],
  ['side', [28, 6, 0], [0, 5, 0]],
  ['top', [0.1, 30, 0.1], [0, 4, 0]],
  ['persp', [16, 9, 18], [0, 4.5, 0]],
]
for (const [name, pos, tgt] of views) {
  await page.evaluate(([pos, tgt]) => {
    const api = window.__aca
    if (!api) return
    api.camera.position.set(pos[0], pos[1], pos[2])
    api.camera.lookAt(tgt[0], tgt[1], tgt[2])
    api.camera.updateMatrixWorld()
    api.gl.render(api.scene, api.camera)
  }, [pos, tgt])
  await new Promise((r) => setTimeout(r, 400))
  await page.screenshot({ path: `docs/view-${name}.png` })
}
console.log(logs.slice(0, 30).join('\n'))
await browser.close()

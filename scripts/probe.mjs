import puppeteer from 'puppeteer-core'
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1000, height: 760 },
})
const page = await browser.newPage()
page.on('pageerror', (e) => console.log('PAGEERROR: ' + e.message))
await page.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2', timeout: 90000 })
await new Promise((r) => setTimeout(r, 8000))
const layers = ['platform', 'columns', 'walls', 'dougong', 'beams', 'rafters', 'tiles', 'ridges']
await page.evaluate(([layers]) => {
  const api = window.__aca
  api.camera.position.set(-24, 7, 9)
  api.camera.lookAt(0, 4.5, 0)
  api.camera.updateMatrixWorld()
}, [layers])
for (const only of layers) {
  await page.evaluate(([layers, only]) => {
    const api = window.__aca
    for (const l of layers) api.assembler.setLayerVisible(l, l === only)
    api.gl.render(api.scene, api.camera)
  }, [layers, only])
  await new Promise((r) => setTimeout(r, 250))
  await page.screenshot({ path: `docs/layer-${only}.png` })
}
await browser.close()

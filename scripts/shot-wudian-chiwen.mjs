/** 庑殿吻兽/垂脊接头截图：node scripts/shot-wudian-chiwen.mjs <输出前缀> [预设名片段] */
import puppeteer from 'puppeteer-core'
const [,, prefix = 'docs/render/__wd-joint', preset = '三间庑殿'] = process.argv
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1200, height: 850 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 7000))
const ids = await p.evaluate(() => [...document.querySelector('select').options].map((o) => o.value))
const id = ids.find((v) => v.includes(preset)) || ids[1]
await p.select('select', id)
await new Promise((r) => setTimeout(r, 3000))
const pos = await p.evaluate(() => {
  let found = null
  window.__aca.scene.traverse((o) => {
    if (found || !/ridge_chiwen/.test(o.name || '') || !o.isInstancedMesh) return
    const M = o.matrixWorld.constructor
    const m = new M()
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m)
      const w = m.clone().premultiply(o.matrixWorld)
      const e = w.elements
      if (e[12] > 0.5) { found = [e[12], e[13], e[14]]; break }
    }
  })
  return found
})
console.log('chiwen world', pos)
if (!pos) { await b.close(); process.exit(1) }
const views = [
  ['top', [pos[0], pos[1] + 9, 4], [pos[0], pos[1], 0], 34],
  ['iso', [pos[0] + 4, pos[1] + 4.5, 6], [pos[0], pos[1] - 0.3, 0], 32],
  ['side', [pos[0] + 7, pos[1] + 1.8, 0.01], [pos[0], pos[1] - 0.2, 0], 30],
]
for (const [tag, cam, tgt, fov] of views) {
  await p.evaluate(([pos, tgt, fov]) => {
    const { camera, controls } = window.__aca
    camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...pos)
    controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
  }, [cam, tgt, fov])
  await new Promise((r) => setTimeout(r, 800))
  const out = `${prefix}-${tag}.png`
  await p.screenshot({ path: out, clip: { x: 0, y: 58, width: 830, height: 780 } })
  console.log('->', out)
}
await b.close()

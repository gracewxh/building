/**
 * 诊断：只留柱头科，绕一朵斗栱拍一圈，确认多出来的方块到底是什么
 *   node scripts/shot-dg-probe.mjs
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1100, height: 800 },
})
const p = await b.newPage()
p.on('requestfailed', (r) => console.log('[404]', r.url().slice(0, 120)))
p.on('response', (r) => {
  if (r.status() >= 400) console.log('[HTTP', r.status(), ']', r.url().slice(0, 120))
})
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 6000))
const wait = (ms = 800) => new Promise((r) => setTimeout(r, ms))

const cam = (x, y, z, tx, ty, tz) =>
  p.evaluate(
    ([x, y, z, tx, ty, tz]) => {
      const { camera, controls } = window.__aca
      camera.position.set(x, y, z)
      controls.target.set(tx, ty, tz)
      camera.lookAt(tx, ty, tz)
    },
    [x, y, z, tx, ty, tz],
  )

// 只留柱头科
const isolate = (keep) =>
  p.evaluate((keep) => {
    const { scene } = window.__aca
    const out = []
    scene.traverse((o) => {
      if (o.name?.startsWith('dg.')) {
        const k = o.name.split('.')[1]
        o.visible = k === keep
        if (k !== keep) out.push(o.name)
      }
    })
    return out.length
  }, keep)

console.log('隐藏:', await isolate('pillar'), '个平身科/角科节点')

const shot = async (path) => {
  await wait(600)
  await p.screenshot({ path })
  console.log('->', path)
}

// 柱头科在 (2.46, -4.58)，斗栱底 4.74，高约 0.9
// 1) 从檐外斜 45°
await cam(4.4, 5.9, -2.2, 2.46, 5.15, -4.58)
await shot('docs/_dg-probe-a.png')
// 2) 正侧面（沿 x 轴，看进深方向的轮廓）
await cam(5.6, 5.25, -4.58, 2.46, 5.2, -4.58)
await shot('docs/_dg-probe-b.png')
// 3) 从室内看（+y 侧）
await cam(2.46, 5.4, -0.2, 2.46, 5.2, -4.58)
await shot('docs/_dg-probe-c.png')
// 4) 正上方俯视
await cam(2.46, 6.6, -3.4, 2.46, 5.1, -4.58)
await shot('docs/_dg-probe-d.png')

await b.close()

/**
 * 枋子近景：贴近某一间看「斗栱 + 枋子 + 桁」的层叠关系
 *   node scripts/shot-dg-fang-detail.mjs
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1200, height: 900 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 6000))
const wait = (ms = 900) => new Promise((r) => setTimeout(r, ms))

const cam = (x, y, z, tx = 0, ty = 3.0, tz = 0) =>
  p.evaluate(
    ([x, y, z, tx, ty, tz]) => {
      const { camera, controls } = window.__aca
      camera.position.set(x, y, z)
      controls.target.set(tx, ty, tz)
      camera.lookAt(tx, ty, tz)
    },
    [x, y, z, tx, ty, tz],
  )

const shot = async (path) => {
  await wait(600)
  await p.screenshot({ path })
  console.log('->', path)
}

// 把辅助线（椽/桁骨架）关掉，只看实体
const hideLines = () =>
  p.evaluate(() => {
    const removed = []
    window.__aca.scene.traverse((o) => {
      if ((o.type.includes('Line')) && o.visible) {
        o.visible = false
        removed.push(o.name || o.type)
      }
    })
    return removed.length
  })

console.log('隐藏线框:', await hideLines(), '条')

// 标高：台明 0.8 + 柱高 3.94 = 柱顶 4.74；平板枋顶 4.868；斗栱顶 5.457；
// 正心枋.上顶 5.777（= 正心桁底）。檐柱 y = -4.05（进深 8.1 的一半）。
// 1) 檐外 3/4 近景
await cam(3.2, 5.0, -7.2, 0, 5.05, -4.05)
await shot('docs/_fang-detail-a.png')

// 2) 正对檐口（略仰）
await cam(0, 4.9, -7.0, 0, 5.1, -4.05)
await shot('docs/_fang-detail-b.png')

// 3) 廊内看井口枋 / 里拽枋
await cam(0, 5.1, -1.6, 0, 5.25, -4.05)
await shot('docs/_fang-detail-c.png')

// 4) 顺面阔方向切片（近似剖面）
await cam(7.0, 5.05, -4.05, 0, 5.05, -4.05)
await shot('docs/_fang-detail-d.png')

await b.close()

/**
 * 雀替隔离诊断：只显示雀替（其余隐藏），从正前方 / 侧上方看它们的朝向与位置。
 */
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

const setRange = (label, val) =>
  p.evaluate(([label, val]) => {
    const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
    const el = row?.querySelector('input[type=range]')
    if (!el) return 'no'
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(val))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return el.value
  }, [label, val])

const setSelect = (label, optText) =>
  p.evaluate(([label, optText]) => {
    const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
    const el = row?.querySelector('select')
    if (!el) return 'no'
    const opt = [...el.options].find((o) => o.textContent.trim() === optText)
    if (!opt) return 'no-opt'
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return opt.value
  }, [label, optText])

const cam = (pos, tgt, fov) =>
  p.evaluate(([pos, tgt, fov]) => {
    const { camera, controls } = window.__aca
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.position.set(...pos)
    controls.target.set(...tgt)
    camera.lookAt(...tgt)
    controls.update?.()
  }, [pos, tgt, fov])

/** 只留雀替，并打印每件的位置与朝向（矩阵前两列 = 局部 X/Y 轴的世界方向） */
const isolate = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    const keep = new Set()
    const groups = []
    scene.traverse((o) => {
      if (o.name?.startsWith('queti.')) {
        groups.push(o)
        if (groups.length <= 1) o.traverse((c) => keep.add(c))
      }
    })
    scene.traverse((o) => {
      if (!o.isMesh) return
      o.visible = keep.has(o)
    })
    return groups.slice(0, 6).map((g) => {
      const e = g.matrixWorld.elements
      return {
        id: g.name.slice(6),
        pos: [+e[12].toFixed(2), +e[13].toFixed(2), +e[14].toFixed(2)],
        // 局部 X 轴方向（世界）
        ax: [+e[0].toFixed(2), +e[1].toFixed(2), +e[2].toFixed(2)],
      }
    })
  })

const shot = async (path) => {
  await new Promise((r) => setTimeout(r, 1200))
  await p.screenshot({ path, clip: { x: 0, y: 58, width: 1100, height: 900 } })
  console.log('->', path)
}

await setRange('面阔间数', 3)
await setRange('进深间数', 3)
await new Promise((r) => setTimeout(r, 2500))
await setSelect('屋顶形式', '悬山')
await new Promise((r) => setTimeout(r, 2000))
await setSelect('廊', '无')
await new Promise((r) => setTimeout(r, 2500))

console.log(JSON.stringify(await isolate(), null, 1))
await cam([-5.6, 3.7, -7.4], [-6.69, 3.5, -4.6], 20)
await shot('docs/render-queti-only-front.png')
await cam([-6.4, 5.6, -6.2], [-6.69, 3.5, -4.58], 22)
await shot('docs/render-queti-only-top.png')

await b.close()

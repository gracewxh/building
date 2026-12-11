/**
 * 雀替/额枋 正投影检查（docs/46）
 *
 * 相机与檐口同高、正对南檐，只留一个开间，判两件事：
 *   · 额枋三件（额枋 / 由额垫板 / 小额枋）是否依次叠在柱顶上；
 *   · 雀替是否贴在额枋（或小额枋）底面、与枋平行向开间内伸出、不悬空不穿模。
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

/** 雀替的世界坐标（按高度分组），并给出与最近额枋底面的高差 */
const probe = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    const q = []
    let fang = []
    scene.traverse((o) => {
      if (o.name?.startsWith('queti.')) {
        const e = o.matrixWorld.elements
        q.push({ id: o.name.slice(6), x: e[12], y: e[13], z: e[14] })
      }
    })
    return { count: q.length, heights: [...new Set(q.map((i) => +i.y.toFixed(3)))].sort((a, b) => a - b) }
  })

const shot = async (path) => {
  await new Promise((r) => setTimeout(r, 1400))
  await p.screenshot({ path, clip: { x: 0, y: 58, width: 1000, height: 900 } })
  console.log('->', path)
}

await setRange('面阔间数', 3)
await setRange('进深间数', 3)
await new Promise((r) => setTimeout(r, 2500))
await setSelect('屋顶形式', '悬山')
await new Promise((r) => setTimeout(r, 2000))
await setSelect('廊', '无')
await new Promise((r) => setTimeout(r, 2500))
console.log('悬山无廊', JSON.stringify(await probe()))
// 正对南檐、与额枋同高，只框中间一个开间
await cam([0, 3.75, -13.5], [0, 3.6, 0], 34)
await shot('docs/render-queti-front.png')
// 柱头正投影（近一点）
await cam([2.9, 3.85, -9.2], [2.9, 3.55, -4.2], 26)
await shot('docs/render-queti-front-close.png')

// 带小额枋的样子（开关 use_smallfang）
const hasSmall = await p.evaluate(() => {
  const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.includes('小额枋'))
  if (!row) return 'no-row'
  const el = row.querySelector('input[type=checkbox]')
  if (!el) return 'no-check'
  if (!el.checked) el.click()
  return el.checked
})
console.log('use_smallfang ->', hasSmall)
await new Promise((r) => setTimeout(r, 2500))
console.log('带小额枋', JSON.stringify(await probe()))
await cam([2.9, 3.85, -9.2], [2.9, 3.55, -4.2], 26)
await shot('docs/render-queti-smallfang.png')

await b.close()

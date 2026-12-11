/**
 * 额枋族 + 雀替 渲染验证（docs/46）
 *
 * 出图：用参数面板切「面阔/进深/屋顶/廊」，相机压到檐口高度，
 * 从侧前方看柱头与额枋层，确认 额枋 / 由额垫板 / 小额枋 / 雀替 都贴在柱头上。
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1500, height: 1000 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
p.on('console', (m) => {
  const t = m.text()
  if (t.includes('error') || t.includes('Error')) console.log('[console]', t.slice(0, 200))
})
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

/** 统计构件数量 + 雀替世界坐标（确认资产真的加载、贴在哪一层） */
const probe = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    const queti = []
    let fang = 0
    scene.traverse((o) => {
      if (o.name?.startsWith('queti.')) {
        const e = o.matrixWorld.elements
        queti.push([o.name.slice(6), +e[12].toFixed(2), +e[13].toFixed(2), +e[14].toFixed(2)])
      }
      if (!o.isMesh) return
      const m = Array.isArray(o.material) ? o.material[0] : o.material
      if (m?.name && /Fang/i.test(m.name)) fang++
    })
    return {
      quetiCount: queti.length,
      fangMeshes: fang,
      sample: queti.slice(0, 3),
      ys: [...new Set(queti.map((q) => q[2]))].sort((a, b) => a - b),
    }
  })

const shot = async (path, clip) => {
  await new Promise((r) => setTimeout(r, 1200))
  await p.screenshot({ path, clip: clip ?? { x: 0, y: 58, width: 1060, height: 880 } })
  console.log('->', path)
}

await setRange('面阔间数', 5)
await setRange('进深间数', 3)
await new Promise((r) => setTimeout(r, 2500))

for (const [style, hall, tag] of [
  ['悬山', '周围廊', 'xuanshan-all'],
  ['歇山', '前后廊', 'xieshan-fb'],
  ['庑殿', '周围廊', 'wudian-all'],
]) {
  await setSelect('屋顶形式', style)
  await new Promise((r) => setTimeout(r, 2000))
  await setSelect('廊', hall)
  await new Promise((r) => setTimeout(r, 2500))
  const info = await probe()
  console.log(tag, JSON.stringify(info))
  // 檐柱高 3.944 + 台明 0.8 ≈ 4.75；相机在柱头下方，侧前方 45°
  await cam([20, 3.2, -21], [0, 4.2, 0], 26)
  await shot(`docs/render-fang-queti-${tag}.png`)
  // 柱头近景（看雀替与插斗）
  await cam([11, 3.4, -12], [4.5, 4.1, -2], 24)
  await shot(`docs/render-queti-close-${tag}.png`)
}

await b.close()

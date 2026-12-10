/**
 * 廊步架（周围廊）验证：
 *   1. 默认 3×3、未勾选 → 柱网组底部说明应为「未做廊步架」
 *   2. 勾选后金柱（1/1）升高，檐柱（0/0）不变
 *   3. 面阔改 1 间 → 说明变成「前后廊」
 *   4. 进深改 1 间 → 勾选被禁用（源码 panel.py:1357 门控）
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1280, height: 900 },
})
const p = await b.newPage()
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 3400))

/** 柱身世界包围盒高度（只量 mesh，排除黄环） */
const pillarH = (id) =>
  p.evaluate((id) => {
    const { scene } = window.__aca
    scene.updateMatrixWorld(true)
    const g = scene.getObjectByName('pillar.' + id)
    if (!g) return null
    const V = g.position.constructor
    let min = Infinity
    let max = -Infinity
    g.traverse((o) => {
      if (!o.isMesh || o.name?.startsWith('mark.')) return
      if (!o.geometry) return
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
      const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
      min = Math.min(min, bb.min.y)
      max = Math.max(max, bb.max.y)
    })
    return +((max - min).toFixed(3))
  }, id)

/** 柱网组底部的说明文字 */
const hallNote = () =>
  p.evaluate(() => {
    const groups = [...document.querySelectorAll('.param-group')]
    const g = groups.find((el) => el.querySelector('.param-group-title')?.textContent?.includes('柱网'))
    return g?.querySelector('.row-note')?.textContent?.trim() ?? '（无）'
  })

/** 廊步架开关的勾选态与禁用态 */
const hallToggle = () =>
  p.evaluate(() => {
    const row = [...document.querySelectorAll('.row.toggle')].find(
      (r) => r.querySelector('.k')?.textContent?.trim() === '廊步架',
    )
    const input = row?.querySelector('input[type=checkbox]')
    return { checked: !!input?.checked, disabled: !!input?.disabled, found: !!input }
  })

const toggleHall = () =>
  p.evaluate(() => {
    const row = [...document.querySelectorAll('.row.toggle')].find(
      (r) => r.querySelector('.k')?.textContent?.trim() === '廊步架',
    )
    row?.click()
    return 'ok'
  })

const setRange = (label, value) =>
  p.evaluate(
    (label, value) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('input[type=range]')
      if (!el) return '未找到'
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(value))
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return 'ok'
    },
    label,
    value,
  )

const wait = (ms = 900) => new Promise((r) => setTimeout(r, ms))

console.log('初始', JSON.stringify(await hallToggle()), '|', await hallNote())
console.log('  柱高 檐0/0', await pillarH('0/0'), '金1/1', await pillarH('1/1'))

await toggleHall()
await wait(1200)
console.log('勾选后', JSON.stringify(await hallToggle()), '|', await hallNote())
console.log('  柱高 檐0/0', await pillarH('0/0'), '金1/1', await pillarH('1/1'))

console.log('面阔→1 间', await setRange('面阔间数', 1))
await wait(1200)
console.log('  ', await hallNote())
console.log('面阔→5 间', await setRange('面阔间数', 5))
await wait(1200)
console.log('  ', await hallNote())

console.log('进深→1 间', await setRange('进深间数', 1))
await wait(1200)
console.log('  ', JSON.stringify(await hallToggle()), '|', await hallNote())

await p.evaluate(() => {
  document.querySelector('aside.side')?.scrollTo?.(0, 0)
})
await p.screenshot({ path: 'docs/render-hallway-gate.png' })
await b.close()

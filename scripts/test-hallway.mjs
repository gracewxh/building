/**
 * 廊（前/后/前后/两山/周围）逐档验证：
 *   读场景里每根柱的柱身高度（按 pillarID），输出矩阵。
 *   期望（3 间进深、x 内圈）：
 *     front      → 只 y=1 那排升
 *     back       → 只 y=2 那排升
 *     front_back → y=1、y=2 两排
 *     east_west  → 只 x=1、x=末 两列
 *     all        → 内圈全升（源码口径）
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 900 },
})
const p = await b.newPage()
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 4200))

const wait = (ms = 900) => new Promise((r) => setTimeout(r, ms))

/** 柱高矩阵：{ 'x/y': 柱身高 } */
const matrix = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    scene.updateMatrixWorld(true)
    const out = {}
    scene.traverse((o) => {
      if (!o.name?.startsWith('pillar.')) return
      let min = Infinity
      let max = -Infinity
      o.traverse((m) => {
        if (!m.isMesh || !m.geometry) return
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
        const bb = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)
        min = Math.min(min, bb.min.y)
        max = Math.max(max, bb.max.y)
      })
      if (Number.isFinite(min)) out[o.name.slice(7)] = +(max - min).toFixed(2)
    })
    return out
  })

const setHall = (v) =>
  p.evaluate((v) => {
    const row = [...document.querySelectorAll('.param-group .row')].find(
      (r) => r.querySelector('.k')?.textContent?.trim() === '廊',
    )
    const el = row?.querySelector('select')
    if (!el) return '未找到'
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, v)
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return el.value
  }, v)

const setRange = (label, v) =>
  p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('input[type=range]')
      if (!el) return '未找到'
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v))
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return 'ok'
    },
    label,
    v,
  )

const note = () =>
  p.evaluate(() => {
    const g = [...document.querySelectorAll('.param-group')].find((el) =>
      el.querySelector('.param-group-title')?.textContent?.includes('柱网'),
    )
    return g?.querySelector('.row-note')?.textContent?.trim() ?? '（无）'
  })

/** 按 y 行输出矩阵，未升高的柱显示 ·（升高的显示实际柱高） */
const dump = (m) => {
  const ids = Object.keys(m)
  const xs = [...new Set(ids.map((s) => +s.split('/')[0]))].sort((a, c) => a - c)
  const ys = [...new Set(ids.map((s) => +s.split('/')[1]))].sort((a, c) => a - c)
  const base = Math.min(...Object.values(m))
  return ys
    .map(
      (y) =>
        `   y=${y}  ` +
        xs
          .map((x) => {
            const v = m[`${x}/${y}`]
            if (v === undefined) return '  --'
            return Math.abs(v - base) < 0.01 ? '  · ' : v.toFixed(2)
          })
          .join(' '),
    )
    .join('\n')
}

let baseline = null
const show = async (label) => {
  const m = await matrix()
  if (!baseline) baseline = m
  // 相对「无廊」基线统计真正被廊步架抬升的柱
  const raised = Object.entries(m).filter(([id, v]) => v - (baseline[id] ?? v) > 0.3)
  console.log(`${label.padEnd(12)} 抬升 ${raised.length} 根 | ${await note()}`)
  console.log(dump(m))
}

console.log('=== 3 间 × 3 间（悬山，x 内圈 = 1,2）')
for (const v of ['none', 'front', 'back', 'front_back', 'east_west', 'all']) {
  await setHall(v)
  await wait()
  await show(v)
}

console.log('=== 面阔 5 间 × 进深 3 间（前廊应只升 y=1 的 x=1..4）')
baseline = null
await setRange('面阔间数', 5)
await wait(1100)
await setHall('none')
await wait(900)
await show('5 间·无廊')
await setHall('front')
await wait(900)
await show('5 间·前廊')
await setHall('east_west')
await wait(900)
await show('5 间·两山廊')

console.log('=== 进深 1 间：前后/周围档应禁用')
await setRange('进深间数', 1)
await wait(1100)
console.log(
  await p.evaluate(() => {
    const row = [...document.querySelectorAll('.param-group .row')].find(
      (r) => r.querySelector('.k')?.textContent?.trim() === '廊',
    )
    const sel = row?.querySelector('select')
    return [...sel.options].map((o) => `${o.textContent}${o.disabled ? '(禁用)' : ''}`).join(' | ')
  }),
  '|',
  await note(),
)

await p.screenshot({ path: 'docs/render-hallway-side.png' })
await b.close()

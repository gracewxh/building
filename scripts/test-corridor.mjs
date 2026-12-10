/**
 * 廊宽验证（docs/35）
 * ---------------------------------------------------------------------------
 * 假设：源码没有独立「廊宽」参数，廊占柱网最外一间，所以：
 *   进深 3 间 → 廊深 = y_2（进深次间）；进深 ≥5 间 → y_3
 *   面阔 3 间 → 两山廊宽 = x_2（次间）；5 间 → x_3；7/9 间 → x_4
 * 验证三件事：
 *   1. 廊宽块只在有廊时出现，两行 = 当前廊占的那一间；
 *   2. 拖「廊深」→ 通进深与金柱高同时变（金柱 = 廊深 × 举架系数）；
 *   3. 拖「廊宽（两山）」→ 通面阔变，柱位外移。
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
const wait = (ms = 950) => new Promise((r) => setTimeout(r, ms))

const setSelect = (label, v) =>
  p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('select')
      if (!el) return '未找到'
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, v)
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return el.value
    },
    label,
    v,
  )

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

/** 廊宽块的读数：每行 { 标签, 值, 备注 } */
const corridorRows = () =>
  p.evaluate(() => {
    const box = document.querySelector('.corridor-box')
    if (!box) return null
    const head = box.querySelector('.corridor-head')?.textContent?.trim()
    const rows = [...box.querySelectorAll('.row')].map((r) => ({
      k: r.querySelector('.k')?.textContent?.trim(),
      v: r.querySelector('.v')?.textContent?.trim(),
      note: r.querySelector('.note')?.textContent?.trim(),
    }))
    return { head, rows }
  })

/** 场景读数：柱位范围 + 每根柱的柱身高度 */
const scene = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    scene.updateMatrixWorld(true)
    const pos = {}
    const h = {}
    scene.traverse((o) => {
      if (!o.name?.startsWith('pillar.')) return
      const V = o.position.constructor
      const wp = o.getWorldPosition(new V())
      const id = o.name.slice(7)
      pos[id] = [+wp.x.toFixed(2), +wp.z.toFixed(2)] // three 的 z = Blender 的 y
      let min = Infinity
      let max = -Infinity
      o.traverse((m) => {
        if (!m.isMesh || !m.geometry) return
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
        const bb = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)
        min = Math.min(min, bb.min.y)
        max = Math.max(max, bb.max.y)
      })
      if (Number.isFinite(min)) h[id] = +(max - min).toFixed(2)
    })
    const xs = Object.values(pos).map((v) => v[0])
    const zs = Object.values(pos).map((v) => v[1])
    return {
      spanX: +(Math.max(...xs) - Math.min(...xs)).toFixed(2),
      spanY: +(Math.max(...zs) - Math.min(...zs)).toFixed(2),
      eave: h['0/0'],
      jin: h['1/1'],
      n: Object.keys(pos).length,
    }
  })

const fmt = (o) => `通面阔 ${o.spanX} / 通进深 ${o.spanY} | 檐柱 ${o.eave} 金柱 ${o.jin}`

console.log('=== 1. 无廊时不该出现廊宽块')
console.log('  廊=none →', JSON.stringify(await corridorRows()))

console.log('=== 2. 3 间 × 3 间，周围廊：廊深 = 进深次间(y_2)、廊宽 = 次间(x_2)')
console.log('  设廊      ', await setSelect('廊', 'all'))
await wait(1100)
console.log('  廊宽块    ', JSON.stringify(await corridorRows()))
const s0 = await scene()
console.log('  场景      ', fmt(s0))

// 初值从滑块上读，不写死（脚本要能跟上默认参数变化）
const depth0 = +(await corridorRows()).rows[0].v.replace(/[^\d.]/g, '')
const depth1 = 2.4
console.log(`=== 3. 拖「廊深」${depth0} → ${depth1}`)
console.log('  设值      ', await setRange('廊深（前后）', depth1))
await wait(1100)
const s1 = await scene()
console.log('  场景      ', fmt(s1))
console.log(
  `  通进深 ${s0.spanY} → ${s1.spanY}（期望 ${(s0.spanY + (depth1 - depth0) * 2).toFixed(2)}：前后各一间）`,
)
console.log(`  金柱 ${s0.jin} → ${s1.jin}（廊深 × 举架系数，应随之变）`)
console.log('  廊宽块    ', JSON.stringify(await corridorRows()))

console.log('=== 4. 面阔 5 间：廊宽应切到梢间(x_3)')
await setRange('面阔间数', 5)
await wait(1200)
console.log('  廊宽块    ', JSON.stringify(await corridorRows()))
const s2 = await scene()
const side0 = +(await corridorRows()).rows[1].v.replace(/[^\d.]/g, '')
const side1 = 2.4
console.log('  场景      ', fmt(s2))
console.log(`  拖「廊宽（两山）」${side0} → ${side1}`, await setRange('廊宽（两山）', side1))
await wait(1100)
const s3 = await scene()
console.log('  场景      ', fmt(s3))
console.log(
  `  通面阔 ${s2.spanX} → ${s3.spanX}（期望 ${(s2.spanX + (side1 - side0) * 2).toFixed(2)}：两山各一间）`,
)

console.log('=== 5. 切回两山廊：只剩「廊宽（两山）」一行')
await setSelect('廊', 'east_west')
await wait(1000)
console.log('  廊宽块    ', JSON.stringify(await corridorRows()))

console.log('=== 6. 组合模式：柱网锁定 → 廊宽滑块也锁')
const comboId = await p.evaluate(() => {
  const preset = document.querySelector('select[aria-label="建筑样例"]')
  // 选一个真的做了廊的组合（三间庑殿带月台 hallway_side='all'），才测得到锁定态
  const opt = preset && [...preset.options].find((o) => o.textContent.includes('带月台'))
  if (!preset || !opt) return null
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
  setter.call(preset, opt.value)
  preset.dispatchEvent(new Event('change', { bubbles: true }))
  return `${opt.value}（${opt.textContent.trim()}）`
})
await wait(2400)
console.log('  切到      ', comboId ?? '未找到组合预设')
console.log(
  '  廊宽块    ',
  await p.evaluate(() => {
    const box = document.querySelector('.corridor-box')
    if (!box) return '（无廊宽块：该组合未做廊）'
    return [...box.querySelectorAll('input[type=range]')]
      .map((el) => `${el.disabled ? '锁' : '可改'}`)
      .join(' | ')
  }),
)
await b.close()

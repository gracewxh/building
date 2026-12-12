/**
 * 性能诊断（只读，不改代码；docs/58 的量化依据）
 *
 * 输出四组数据：
 *   1. 首屏 —— 各资源请求大小/耗时、场景就绪时间、总字节
 *   2. 帧间隔 —— 静止 / 拖视角 / 拖参数 三种状态各 40 帧取 p50/p90
 *   3. 显存 —— renderer.info.memory、纹理尺寸分布
 *   4. React —— 拖参数时每次 input 引起的 Stage 重渲（用 __aca.renderCount）
 *
 * 用法：先 npm run dev（5178），再 node scripts/analyze/diag-perf.mjs
 */
import puppeteer from 'puppeteer-core'

const URL = 'http://127.0.0.1:5178/'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
const errs = []
p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)))

// ── 1. 首屏 ──
const t0 = Date.now()
await p.goto(URL, { waitUntil: 'domcontentloaded' })

let prev = -1
let st = 0
let readyAt = 0
for (let i = 0; i < 80; i++) {
  await new Promise((r) => setTimeout(r, 500))
  const n = await p.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 0 && n === prev) {
    if (++st >= 3) {
      readyAt = Date.now() - t0
      break
    }
  } else st = 0
  prev = n
}

const res = await p.evaluate(() => {
  const list = performance.getEntriesByType('resource')
    .filter((e) => /\.glb|\.png|\.jpg|\.ktx2|\.bin/i.test(e.name))
    .map((e) => ({ name: e.name.replace(/^.*?\/(models|textures|assets)\//, '$1/'), size: e.transferSize, ms: Math.round(e.duration) }))
    .sort((a, b2) => b2.size - a.size)
  const total = list.reduce((a, x) => a + x.size, 0)
  return { list, total, count: list.length }
})

console.log('=== 1. 首屏 ===')
console.log(`  场景就绪（mesh 数稳定）: ${readyAt} ms`)
console.log(`  资产请求 ${res.count} 个 / 合计 ${(res.total / 1048576).toFixed(1)} MB`)
console.log('  最大的 8 个:')
for (const x of res.list.slice(0, 8)) console.log(`    ${(x.size / 1024).toFixed(0)} KB  ${x.ms} ms  ${x.name}`)

// ── 2~3. 帧间隔与显存 ──
const sampleFrames = (n) =>
  p.evaluate(
    (n) =>
      new Promise((done) => {
        const gaps = []
        let last = performance.now()
        const tick = () => {
          const now = performance.now()
          gaps.push(now - last)
          last = now
          if (gaps.length < n) requestAnimationFrame(tick)
          else done(gaps.slice(5).sort((a, b2) => a - b2))
        }
        requestAnimationFrame(tick)
      }),
    n,
  )

const idle = await sampleFrames(40)
const mem = await p.evaluate(() => {
  const gl = window.__aca.gl
  const tex = new Map()
  window.__aca.scene.traverse((o) => {
    if (!o.isMesh) return
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    for (const m of mats) {
      for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap', 'emissiveMap']) {
        const t = m?.[k]
        if (t?.image) {
          const key = `${t.image.width}×${t.image.height}`
          tex.set(key, (tex.get(key) || 0) + 1)
        }
      }
    }
  })
  let calls = 0
  for (let i = 0; i < 20; i++) calls = Math.max(calls, gl.info.render.calls)
  return {
    geometries: gl.info.memory.geometries,
    textures: gl.info.memory.textures,
    programs: gl.info.programs?.length ?? 0,
    calls,
    tex: [...tex.entries()].sort((a, b2) => b2[1] - a[1]),
    dpr: window.devicePixelRatio,
    canvas: [gl.domElement.width, gl.domElement.height],
  }
})

console.log('\n=== 2. 静止 ===')
console.log(`  p50 ${idle[Math.floor(idle.length / 2)].toFixed(0)} ms | p90 ${idle[Math.floor(idle.length * 0.9)].toFixed(0)} ms`)

console.log('\n=== 3. 显存 / 资源 ===')
console.log(`  几何 ${mem.geometries} | 纹理 ${mem.textures} | 着色程序 ${mem.programs} | draw call ${mem.calls}`)
console.log(`  画布 ${mem.canvas.join('x')}（dpr ${mem.dpr}）`)
console.log(`  纹理尺寸: ${mem.tex.map(([k, n]) => `${k}×${n}`).join('  ')}`)

// ── 拖视角 ──
const canvas = await p.$('canvas')
const bb = await canvas.boundingBox()
const cx = bb.x + bb.width / 2
const cy = bb.y + bb.height / 2
const orbitPromise = sampleFrames(40)
await p.mouse.move(cx, cy)
await p.mouse.down()
for (let i = 0; i < 30; i++) {
  await p.mouse.move(cx + Math.sin(i / 4) * 220, cy + Math.cos(i / 5) * 90)
  await new Promise((r) => setTimeout(r, 16))
}
await p.mouse.up()
const orbit = await orbitPromise
console.log('\n=== 4. 拖视角 ===')
console.log(`  p50 ${orbit[Math.floor(orbit.length / 2)].toFixed(0)} ms | p90 ${orbit[Math.floor(orbit.length * 0.9)].toFixed(0)} ms`)

// ── 拖参数（第一个 range） ──
await p.evaluate(() => {
  window.__prof = { n: 0, total: 0, max: 0, phase: {} }
})
const dragPromise = sampleFrames(40)
const dragInfo = await p.evaluate(async () => {
  const el = document.querySelector('.param-group input[type=range]')
  if (!el) return { err: '找不到 range 控件' }
  const label = el.closest('.row')?.querySelector('.k')?.textContent?.trim() ?? '?'
  const min = Number(el.min)
  const max = Number(el.max)
  const step = Number(el.step) || (max - min) / 40
  const mid = (min + max) / 2
  const set = (v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  // 从中间来回拖 20 次（模拟用户调整）
  for (let i = 0; i < 20; i++) {
    set(mid + Math.sin(i / 2) * ((max - min) / 4))
    await new Promise((r) => requestAnimationFrame(r))
  }
  set(mid)
  return { label, min, max, step }
})
const drag = await dragPromise
const prof = await p.evaluate(() => window.__prof)
console.log('\n=== 5. 拖参数（滑块） ===')
console.log(`  控件「${dragInfo.label}」(${dragInfo.min}~${dragInfo.max})`)
console.log(`  p50 ${drag[Math.floor(drag.length / 2)].toFixed(0)} ms | p90 ${drag[Math.floor(drag.length * 0.9)].toFixed(0)} ms`)
if (prof && prof.n) {
  console.log(
    `  React commit ${prof.n} 次 | 合计 ${prof.total.toFixed(0)} ms | 单次均 ${(prof.total / prof.n).toFixed(1)} ms | 最大 ${prof.max.toFixed(1)} ms`,
  )
  console.log(`  phase: ${JSON.stringify(prof.phase)}`)
} else {
  console.log('  React commit 计数为空（Profiler 未挂上？）')
}
console.log(`  pageerror ${errs.length}`)
errs.slice(0, 3).forEach((e) => console.log(`    ! ${e}`))

await b.close()

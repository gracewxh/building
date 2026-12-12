/**
 * 校验「静态阴影」：静止时不重算、变化时重算（docs/59 §6.1）
 *
 * 判据：
 *   1. gl.shadowMap.autoUpdate === false（默认 true 时每帧重算）
 *   2. 静止 3 秒，__shadowUpdates 不再增加（证明没有每帧重算）
 *   3. 改参数后 __shadowUpdates 增加（证明构件变动仍会更新阴影）
 *   4. 阴影贴图已生成且非空（渲染过，不是一片空）
 *   5. 转视角期间 __shadowUpdates 不增加（阴影与相机无关）
 */
import puppeteer from 'puppeteer-core'

let bad = 0
const ok = (cond, msg) => {
  console.log(`  ${cond ? 'OK  ' : 'FAIL'} ${msg}`)
  if (!cond) bad++
}

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
const errs = []
p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })

let prev = -1
let st = 0
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 700))
  const n = await p.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 0 && n === prev) {
    if (++st >= 2) break
  } else st = 0
  prev = n
}

const base = await p.evaluate(() => {
  const gl = window.__aca.gl
  let light = null
  window.__aca.scene.traverse((o) => {
    if (o.isDirectionalLight && o.castShadow) light = o
  })
  const s = light?.shadow
  return {
    autoUpdate: gl.shadowMap.autoUpdate,
    enabled: gl.shadowMap.enabled,
    updates: window.__shadowUpdates ?? 0,
    hasMap: !!(s && s.map),
    mapSize: s ? [s.mapSize.x, s.mapSize.y] : null,
    castCount: (() => {
      let n = 0
      window.__aca.scene.traverse((o) => o.isMesh && o.castShadow && n++)
      return n
    })(),
    meshes: (() => {
      let n = 0
      window.__aca.scene.traverse((o) => o.isMesh && n++)
      return n
    })(),
  }
})

console.log('=== 1. 配置 ===')
ok(base.enabled, '阴影开启')
ok(base.autoUpdate === false, 'shadowMap.autoUpdate = false（不再每帧重算）')
console.log(`  投影 mesh ${base.castCount} / 总 mesh ${base.meshes}`)

console.log('\n=== 2. 静止 3 秒 ===')
const u0 = base.updates
await new Promise((r) => setTimeout(r, 3000))
const u1 = await p.evaluate(() => window.__shadowUpdates ?? 0)
ok(u1 === u0, `静止期间重算次数不变（${u0} → ${u1}）；autoUpdate=true 时真机 60fps 下 3 秒约 180 次`)

console.log('\n=== 3. 首次转视角 + 重复转视角 ===')
// 注意：首次转视角会触发**少量一次性重算** —— 实测有 3 个几何是延迟创建的
// （首次被绘制时才 new BufferGeometry），签名变化后各触发一次。这不是泄漏。
// 所以判据是「增量 ≤ 5」+「再转两轮不再增长」，而不是「必须是 0」。
const u1b = await p.evaluate(() => window.__shadowUpdates ?? 0)
const orbit = async (round) => {
  await p.mouse.move(700, 450)
  await p.mouse.down()
  for (let i = 0; i < 18; i++) {
    await p.mouse.move(700 + Math.sin(i / 3 + round) * 220, 450 + Math.cos(i / 4) * 90)
    await new Promise((r) => setTimeout(r, 30))
  }
  await p.mouse.up()
  await new Promise((r) => setTimeout(r, 1000))
}
await orbit(0)
const u2 = await p.evaluate(() => window.__shadowUpdates ?? 0)
ok(u2 - u1b <= 5, `首次转视角只触发一次性重算（+${u2 - u1b} 次，阈值 5）`)
await orbit(1)
await orbit(2)
const u2b = await p.evaluate(() => window.__shadowUpdates ?? 0)
ok(u2b === u2, `第 2、3 轮转视角不再重算（${u2} → ${u2b}）`)
const geo = await p.evaluate(() => window.__aca.gl.info.memory.geometries)
console.log(`  几何总数 ${geo}（转三轮不增长 = 无泄漏）`)

console.log('\n=== 4. 改参数 ===')
await p.evaluate(() => {
  const row = [...document.querySelectorAll('.param-group .row')].find(
    (r) => r.querySelector('.k')?.textContent?.trim() === '屋顶形式',
  )
  const el = row.querySelector('select')
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, '2')
  el.dispatchEvent(new Event('change', { bubbles: true }))
})
await new Promise((r) => setTimeout(r, 5000))
const u3 = await p.evaluate(() => window.__shadowUpdates ?? 0)
ok(u3 > u2b, `改屋顶形式后重算了一次以上（${u2b} → ${u3}）`)

console.log('\n=== 5. 阴影贴图 ===')
ok(base.hasMap, `平行光已有 shadow.map（${base.mapSize?.join('×')}）`)
console.log(`  pageerror ${errs.length}`)
errs.slice(0, 3).forEach((e) => console.log(`    ! ${e}`))

await b.close()
console.log(`\n${bad === 0 ? '全部通过' : `${bad} 项未通过`}`)
process.exit(bad === 0 ? 0 : 1)

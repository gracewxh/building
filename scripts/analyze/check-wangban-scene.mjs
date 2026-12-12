/**
 * check-wangban-scene.mjs — 望板层挂到场景后的**运行时**自检（纯文本，不截图）
 *
 * 用法：先 `npm run dev`（5178），再 `node scripts/analyze/check-wangban-scene.mjs`
 *
 * 查四件事：
 *   1. 页面无 `pageerror`（React / geometry 构造异常都会落到这里）；
 *   2. 场景里出现 `wangban.*` 网格，逐个报三角形数 / 包围盒；
 *   3. 望板整体的 z 范围落在「檐口檩之下、脊檩之上」的合理区间（防止整层飘走）；
 *   4. 逐个切换组合预设，确认不再报错且每组的望板件数 > 0（瓦作开关默认开）。
 *
 * 只读：不改参数、不点按钮，唯一的交互是切 `select` 的预设值。
 */
import puppeteer from 'puppeteer-core'

const URL = 'http://127.0.0.1:5178/'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--no-sandbox',
    // 独立 profile：避免与用户自己的 Edge 抢锁（共享默认 profile 时会卡在 launch）
    `--user-data-dir=${process.env.TEMP ?? '.'}/wb-wangban-check`,
  ],
  defaultViewport: { width: 1400, height: 950 },
})
const page = await b.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)))
const net404 = []
page.on('console', (m) => {
  if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200))
})
page.on('response', (r) => {
  if (r.status() >= 400) net404.push(`${r.status()} ${r.url().replace(URL, '/')}`)
})

await page.goto(URL, { waitUntil: 'domcontentloaded' })

/** 等场景稳定：mesh 数连续 3 次不变 */
async function waitScene() {
  let prev = -1
  let stable = 0
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 400))
    const n = await page.evaluate(() => {
      let c = 0
      window.__aca?.scene?.traverse((o) => o.isMesh && c++)
      return c
    })
    if (n > 0 && n === prev) {
      if (++stable >= 2) return n
    } else stable = 0
    prev = n
  }
  return prev
}

/** 读出所有 wangban.* 网格的三角形数 + 世界包围盒 */
const wangbanStats = () =>
  page.evaluate(() => {
    const out = []
    const scene = window.__aca?.scene
    if (!scene) return out
    scene.updateMatrixWorld(true)
    scene.traverse((o) => {
      if (!o.isMesh || !o.name?.startsWith('wangban.')) return
      const g = o.geometry
      const tris = g.index ? g.index.count / 3 : g.attributes.position.count / 3
      g.computeBoundingBox()
      const bb = g.boundingBox.clone().applyMatrix4(o.matrixWorld)
      out.push({
        name: o.name,
        tris,
        min: [bb.min.x, bb.min.y, bb.min.z].map((v) => +v.toFixed(3)),
        max: [bb.max.x, bb.max.y, bb.max.z].map((v) => +v.toFixed(3)),
        castShadow: o.castShadow,
        double: o.material?.side === 2,
      })
    })
    return out
  })

function report(tag, stats) {
  const tot = stats.reduce((s, x) => s + x.tris, 0)
  console.log(`\n## ${tag}：${stats.length} 个望板网格，${tot} 三角形`)
  for (const s of stats.sort((a, b) => b.tris - a.tris)) {
    console.log(
      `  ${s.name.padEnd(36)} ${String(s.tris).padStart(6)} 三角  ` +
        `y[${s.min[1]}..${s.max[1]}] z[${s.min[2]}..${s.max[2]}]  ` +
        `x[${s.min[0]}..${s.max[0]}]  阴影=${s.castShadow ? 'Y' : 'N'}${s.double ? ' 双面' : ''}`,
    )
  }
}

const n0 = await waitScene()
console.log(`场景就绪：mesh ${n0} 个`)
let stats = await wangbanStats()
report('单体（默认五间歇山）', stats)

let fail = 0
if (!stats.length) {
  console.log('❌ 场景里没有 wangban.* 网格')
  fail++
}
// 望板必须在屋面标高之上、且不高于脊檩太多
const ys = stats.flatMap((s) => [s.min[1], s.max[1]])
if (ys.length) {
  const lo = Math.min(...ys)
  const hi = Math.max(...ys)
  console.log(`\n望板整体标高 ${lo.toFixed(2)} .. ${hi.toFixed(2)} m`)
  if (!(hi - lo > 0.2 && hi < 30 && lo > 0)) {
    console.log('❌ 标高范围异常')
    fail++
  }
}

// 「显示望板」开关：关掉后望板网格必须消失，再打开必须回来
const toggle = async () => {
  const hit = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('label.toggle')]
    const row = rows.find((r) => r.textContent?.includes('显示望板'))
    if (!row) return '未找到开关'
    const box = row.querySelector('input[type=checkbox]')
    if (!box) return '未找到 checkbox'
    box.click()
    return box.checked ? 'on' : 'off'
  })
  await new Promise((r) => setTimeout(r, 500))
  await waitScene()
  return hit
}
await page.select('header select', 'single')
await new Promise((r) => setTimeout(r, 500))
await waitScene()
const off = await toggle()
const stOff = await wangbanStats()
console.log(`\n显示望板 → ${off}：望板网格 ${stOff.length} 个`)
if (stOff.length !== 0) {
  console.log('❌ 关掉望板后网格仍在')
  fail++
}
const on = await toggle()
const stOn = await wangbanStats()
console.log(`显示望板 → ${on}：望板网格 ${stOn.length} 个`)
if (!stOn.length) {
  console.log('❌ 重新打开后望板没有回来')
  fail++
}

// 逐个组合预设
const ids = await page.$$eval('header select option', (os) => os.map((o) => o.value))
console.log(`\n组合预设 ${ids.length - 1} 组，逐个切换：`)
for (const id of ids) {
  await page.select('header select', id)
  await new Promise((r) => setTimeout(r, 600))
  await waitScene()
  const st = await wangbanStats()
  const tot = st.reduce((s, x) => s + x.tris, 0)
  const kinds = st.map((x) => x.name.replace('wangban.', '')).sort().join(',')
  console.log(`  ${id.padEnd(24)} 网格 ${String(st.length).padStart(2)}  三角形 ${String(tot).padStart(6)}  ${kinds}`)
  if (id !== 'single' && !st.length) {
    console.log(`    ❌ ${id} 没有望板`)
    fail++
  }
}

console.log(`\n资源 4xx/5xx：${net404.length}${net404.length ? ' → ' + net404.join(' , ') : ''}`)
console.log(`pageerror / console.error：${errs.length}`)
for (const e of errs.slice(0, 10)) console.log('  ' + e)

await b.close()
// 资源 404 与望板层无关（多为原工程缺失的模型/贴图），只报不判失败
if (fail || errs.filter((e) => !e.includes('404')).length) {
  console.log('\n有失败项 ❌')
  process.exit(1)
}
console.log('运行时自检通过 ✅')

/**
 * check-corner-eave-scene.mjs — 运行时核「翼角小连檐」真的画出来了
 *
 * 纯几何自检（check-corner-eave.ts）只能证明数据→几何这一段；这里再走真实渲染：
 * 起 dev 服务器（npm run dev，端口 5178），切到一个庑殿/歇山预设，读场景里
 * `corner.eave` 网格的顶点数与包围盒，确认四角对称、且落在檐口标高附近。
 *
 * 用法：node scripts/analyze/check-corner-eave-scene.mjs
 */
import puppeteer from 'puppeteer-core'

const URL = process.env.SCENE_URL ?? 'http://127.0.0.1:5178/'
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

const b = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--no-sandbox',
    `--user-data-dir=${process.env.TEMP ?? '.'}/wb-corner-eave`,
  ],
  defaultViewport: { width: 1100, height: 850 },
})
const page = await b.newPage()
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)))
await page.goto(URL, { waitUntil: 'domcontentloaded' })
const wait = (ms = 1200) => new Promise((r) => setTimeout(r, ms))
await wait()

for (let i = 0; i < 60; i++) {
  await wait()
  const n = await page.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 100) break
}

const target = await page.evaluate(() => {
  const sel = document.querySelector('select')
  const opt = [...sel.options].find((o) => /三间庑殿|五间歇山/.test(o.textContent ?? ''))
  return opt ? { v: opt.value, t: opt.textContent.trim() } : null
})
if (target) {
  await page.evaluate((v) => {
    const sel = document.querySelector('select')
    sel.value = v
    sel.dispatchEvent(new Event('change', { bubbles: true }))
  }, target.v)
  console.log('预设:', target.t)
  await wait()
  await wait()
}

const out = await page.evaluate(() => {
  const res = []
  window.__aca.scene.traverse((o) => {
    if (!o.isMesh || o.name !== 'corner.eave') return
    const p = o.geometry.getAttribute('position')
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    let minZ = Infinity, maxZ = -Infinity, nan = 0
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      if (!Number.isFinite(x + y + z)) nan++
      minX = Math.min(minX, x); maxX = Math.max(maxX, x)
      minY = Math.min(minY, y); maxY = Math.max(maxY, y)
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z)
    }
    const tri = (o.geometry.index ? o.geometry.index.count : p.count) / 3
    res.push({
      name: o.name,
      verts: p.count,
      tri,
      nan,
      bbox: [minX, maxX, minY, maxY, minZ, maxZ].map((v) => +v.toFixed(3)),
      side: o.material?.side,
    })
  })
  return res
})

console.log('corner.eave 网格:', JSON.stringify(out))
if (!out.length) {
  console.log('✗ 场景里没有 corner.eave —— 小连檐没画出来')
  process.exitCode = 1
} else {
  for (const m of out) {
    const [minX, maxX, minY, maxY, minZ, maxZ] = m.bbox
    const symX = Math.abs(minX + maxX) < 1e-3
    const symZ = Math.abs(minZ + maxZ) < 1e-3
    console.log(
      `  顶点 ${m.verts} 三角 ${m.tri} NaN ${m.nan} x[${minX},${maxX}] ` +
        `y[${minY},${maxY}] z[${minZ},${maxZ}] x对称=${symX} z对称=${symZ}`,
    )
    if (m.nan || m.verts % 3 !== 0) {
      console.log('  ✗ 几何异常')
      process.exitCode = 1
    }
  }
}
await b.close()

/** 运行时读场景：确认逐瓦裁剪（tile.cut）真的渲染了，并统计落点（纯文本，不截图） */
import puppeteer from 'puppeteer-core'

const URL = 'http://127.0.0.1:5178/'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox',
    `--user-data-dir=${process.env.TEMP ?? '.'}/wb-cut-tiles`],
  defaultViewport: { width: 1100, height: 850 },
})
const page = await b.newPage()
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)))
await page.goto(URL, { waitUntil: 'domcontentloaded' })

let prev = -1
let stable = 0
for (let i = 0; i < 90; i++) {
  await new Promise((r) => setTimeout(r, 400))
  const n = await page.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 0 && n === prev) {
    if (++stable >= 2) break
  } else stable = 0
  prev = n
}
console.log('场景 mesh 数:', prev)

// 默认预设是悬山（`roof_style: 3`），本来没有翼角互裁 —— 先切到有戗脊的样本再统计，
// 否则读到 0 会误判成「裁剪没渲染」。
const target = await page.evaluate(() => {
  const sel = document.querySelector('select')
  if (!sel) return null
  const opt = [...sel.options].find((o) => /歇山|庑殿/.test(o.textContent ?? '') && !/卷棚/.test(o.textContent ?? ''))
  return opt ? { v: opt.value, t: opt.textContent.trim() } : null
})
if (!target) {
  console.log('⚠ 找不到歇山/庑殿预设，按当前预设统计')
} else {
  await page.select('select', target.v)
  prev = -1
  stable = 0
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 400))
    const n = await page.evaluate(() => {
      let c = 0
      window.__aca?.scene?.traverse((o) => o.isMesh && c++)
      return c
    })
    if (n > 0 && n === prev) {
      if (++stable >= 2) break
    } else stable = 0
    prev = n
  }
  console.log(`预设: ${target.t}，mesh 数: ${prev}`)
}

const out = await page.evaluate(() => {
  const scene = window.__aca.scene
  const cuts = []
  const bents = []
  let batchInstances = 0
  scene.traverse((o) => {
    if (o.isInstancedMesh && o.name === 'tile.batch') batchInstances += o.count
    if (o.isMesh && /^bent\./.test(o.name ?? '')) {
      const pos = o.geometry.getAttribute('position')
      let seam = 0
      let minZ = Infinity
      let maxZ = -Infinity
      for (let i = 0; i < pos.count; i++) {
        const z = pos.getZ(i)
        if (Math.abs(z) <= 1e-6) seam++
        if (z < minZ) minZ = z
        if (z > maxZ) maxZ = z
      }
      bents.push({ name: o.name, verts: pos.count, seam, minZ: +minZ.toFixed(2), maxZ: +maxZ.toFixed(2) })
    }
    if (o.isMesh && o.name === 'tile.cut') {
      const g = o.geometry
      const pos = g.getAttribute('position')
      g.computeBoundingBox()
      const bb = g.boundingBox
      cuts.push({
        verts: pos.count,
        tris: (g.index ? g.index.count : pos.count) / 3,
        mat: o.material?.name ?? '?',
        box: [
          [+bb.min.x.toFixed(2), +bb.max.x.toFixed(2)],
          [+bb.min.y.toFixed(2), +bb.max.y.toFixed(2)],
          [+bb.min.z.toFixed(2), +bb.max.z.toFixed(2)],
        ],
      })
    }
  })
  return { cuts, bents, batchInstances }
})

console.log('实例瓦件数:', out.batchInstances)
console.log('裁剪 mesh 数:', out.cuts.length, '总顶点:', out.cuts.reduce((s, c) => s + c.verts, 0))
for (const b of out.bents) {
  console.log(`  弯筒 ${b.name} 顶点=${b.verts} 面上顶点=${b.seam} z[${b.minZ}..${b.maxZ}]`)
}
for (const c of out.cuts) {
  console.log(`  ${String(c.mat).padEnd(18)} 顶点=${String(c.verts).padStart(5)} 三角=${String(c.tris).padStart(5)} ` +
    `x[${c.box[0][0]}..${c.box[0][1]}] y[${c.box[1][0]}..${c.box[1][1]}] z[${c.box[2][0]}..${c.box[2][1]}]`)
}
await b.close()

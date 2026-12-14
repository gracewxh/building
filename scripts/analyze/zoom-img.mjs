/**
 * 把用户截图放大到像素级便于看清造型：`node scripts/analyze/zoom-img.mjs <png> <out.png> [scale]`
 * 走 base64 内联，避开非 ASCII 路径的 file:// 读取限制。
 */
import { readFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const src = process.argv[2]
const out = process.argv[3]
const scale = +(process.argv[4] ?? 4)
const b64 = readFileSync(src).toString('base64')
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--no-sandbox'],
  defaultViewport: { width: 1200, height: 1000 },
})
const p = await b.newPage()
await p.setContent(`<body style="margin:0;background:#111"><img id="i" style="image-rendering:pixelated;transform-origin:0 0" src="data:image/png;base64,${b64}"></body>`)
await p.waitForFunction(() => document.getElementById('i').complete)
const sz = await p.evaluate((s) => {
  const i = document.getElementById('i')
  i.style.width = i.naturalWidth * s + 'px'
  const r = i.getBoundingClientRect()
  return [i.naturalWidth, i.naturalHeight, r.width, r.height]
}, scale)
console.log('size', sz)
await p.screenshot({ path: out, clip: { x: 0, y: 0, width: Math.min(1200, sz[2]), height: Math.min(1000, sz[3]) } })
await b.close()

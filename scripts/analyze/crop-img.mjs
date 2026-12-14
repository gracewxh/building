/**
 * 裁一块图并放大（截图后看清细节）：`node scripts/analyze/crop-img.mjs <in> <out> x0,y0,x1,y1 [scale]`
 * 走 base64 内联，避开非 ASCII 路径。
 */
import { readFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const [src, out, boxArg, scaleArg] = [process.argv[2], process.argv[3], process.argv[4] ?? '0,0,120,120', process.argv[5] ?? '4']
const [x0, y0, x1, y1] = boxArg.split(',').map(Number)
const scale = Number(scaleArg)
const w = x1 - x0
const h = y1 - y0
const b64 = readFileSync(src).toString('base64')
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--no-sandbox'],
  defaultViewport: { width: Math.min(1800, w * scale), height: Math.min(1200, h * scale) },
})
const p = await b.newPage()
await p.setContent(
  `<body style="margin:0;overflow:hidden;background:#111">` +
    `<img id="i" style="position:absolute;left:${-x0 * scale}px;top:${-y0 * scale}px;` +
    `width:${w * scale * (1 / 1)}px;image-rendering:pixelated;transform-origin:0 0" src="data:image/png;base64,${b64}">` +
    `</body>`,
)
await p.waitForFunction(() => document.getElementById('i').complete)
// 先按原图像素宽度定位：把整图缩放到 scale，再靠 left/top 偏移截目标块
await p.evaluate(
  ({ scale, w, h }) => {
    const i = document.getElementById('i')
    i.style.width = i.naturalWidth * scale + 'px'
    i.style.height = 'auto'
    void w
    void h
  },
  { scale, w, h },
)
await p.screenshot({ path: out, clip: { x: 0, y: 0, width: Math.min(1800, w * scale), height: Math.min(1200, h * scale) } })
await b.close()
console.log('ok', out)

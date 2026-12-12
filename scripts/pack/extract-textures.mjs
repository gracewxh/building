/**
 * 把 GLB 内嵌贴图抽成外部共享文件（docs/59）。
 *
 * 为什么：52 个 GLB 合计 126.9 MB，其中贴图 **114.1 MB（90%）**，而唯一贴图只有
 * 25 张 / 11.4 MB —— 冗余 90%。一张 `Plastic007_2K_PNG_NormalGL`（1.0 MB，Blender
 * 默认材质的通用法线图）被内嵌在 42 个文件里，`Plastic007_1_2K_PNG_Color`（1.2 MB）
 * 37 份。内嵌字节没有独立 URL，浏览器无法跨文件复用，等于同一张图下载几十次。
 *
 * 做法：把每个 image 的 bufferView 写成 `public/models/tex/<sha1>.<ext>`，
 * 再把 GLB 里 `images[].bufferView` 换成 `images[].uri = '../tex/<sha1>.<ext>'`，
 * 同时重建 BIN（剔掉贴图字节、重排 bufferView 偏移、更新 accessor 索引）。
 *
 * 不改的东西：顶点/索引/材质参数/UV/sampler/节点层级 —— 一个字节都不动。
 * 验证：scripts/analyze/check-glb-untouched.mjs（几何哈希 + 材质 JSON 逐项比对）。
 *
 * 用法：
 *   node scripts/pack/extract-textures.mjs --dry         只统计
 *   node scripts/pack/extract-textures.mjs                原地改写 public/models/**
 *   node scripts/pack/extract-textures.mjs --only pillar  只处理名字含 pillar 的
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative } from 'node:path'

const ROOT = 'public/models'
const TEX_DIR = join(ROOT, 'tex')
const args = process.argv.slice(2)
const DRY = args.includes('--dry')
const onlyIdx = args.indexOf('--only')
const ONLY = onlyIdx >= 0 ? args[onlyIdx + 1] : null

/** 解析 GLB → { json, bin } */
function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('不是 GLB')
  let off = 12
  let json = null
  let bin = Buffer.alloc(0)
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off)
    const type = buf.readUInt32LE(off + 4)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'))
    else if (type === 0x004e4942) bin = data
    off += 8 + len
  }
  if (!json) throw new Error('缺 JSON chunk')
  return { json, bin }
}

/** 组装 GLB（JSON 用空格补齐、BIN 用 0 补齐，块长度均按 4 字节对齐） */
function buildGlb(json, bin) {
  let js = Buffer.from(JSON.stringify(json), 'utf8')
  const jsPad = (4 - (js.length % 4)) % 4
  if (jsPad) js = Buffer.concat([js, Buffer.alloc(jsPad, 0x20)])
  const binPad = (4 - (bin.length % 4)) % 4
  const b0 = binPad ? Buffer.concat([bin, Buffer.alloc(binPad)]) : bin
  const total = 12 + 8 + js.length + (b0.length ? 8 + b0.length : 0)
  const head = Buffer.alloc(12)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(total, 8)
  const jh = Buffer.alloc(8)
  jh.writeUInt32LE(js.length, 0)
  jh.writeUInt32LE(0x4e4f534a, 4)
  const parts = [head, jh, js]
  if (b0.length) {
    const bh = Buffer.alloc(8)
    bh.writeUInt32LE(b0.length, 0)
    bh.writeUInt32LE(0x004e4942, 4)
    parts.push(bh, b0)
  }
  return Buffer.concat(parts)
}

const align4 = (n) => (n + 3) & ~3
const sha1 = (b) => createHash('sha1').update(b).digest('hex').slice(0, 16)
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** 把单个 GLB 的贴图外置，返回统计 */
function extract(file) {
  const buf = readFileSync(file)
  const { json, bin } = parseGlb(buf)
  const images = json.images ?? []
  if (!images.some((im) => im.bufferView !== undefined)) return { skip: true }

  // ① 抽贴图字节到外部文件
  const imageBv = new Set()
  const texFiles = []
  for (const im of images) {
    if (im.bufferView === undefined) continue
    const bv = json.bufferViews[im.bufferView]
    imageBv.add(im.bufferView)
    const bytes = bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength)
    const ext = EXT[im.mimeType] ?? 'png'
    const name = `${sha1(bytes)}.${ext}`
    const out = join(TEX_DIR, name)
    if (!DRY && !existsSync(out)) writeFileSync(out, bytes)
    texFiles.push({ im, name })
  }

  // ② 重建 BIN：只保留非贴图的 bufferView，逐块 4 字节对齐
  const remap = new Map() // oldIndex → newIndex
  const outViews = []
  const chunks = []
  let off = 0
  json.bufferViews.forEach((bv, i) => {
    if (imageBv.has(i)) return
    const start = bv.byteOffset ?? 0
    off = align4(off)
    const gap = off - (chunks.reduce((a, c) => a + c.length, 0))
    if (gap > 0) chunks.push(Buffer.alloc(gap))
    chunks.push(bin.subarray(start, start + bv.byteLength))
    off += bv.byteLength
    const next = { ...bv, byteOffset: off - bv.byteLength }
    remap.set(i, outViews.length)
    outViews.push(next)
  })
  const newBin = Buffer.concat(chunks)

  // ③ 更新所有 bufferView 引用（accessor 与 sparse）
  const fix = (holder, key) => {
    if (holder && holder[key] !== undefined) {
      const nv = remap.get(holder[key])
      if (nv === undefined) throw new Error(`${file}: 引用了已删除的 bufferView ${holder[key]}`)
      holder[key] = nv
    }
  }
  for (const a of json.accessors ?? []) {
    fix(a, 'bufferView')
    if (a.sparse) {
      fix(a.sparse.indices, 'bufferView')
      fix(a.sparse.values, 'bufferView')
    }
  }

  // ④ images 改外链（路径相对 GLB 文件：public/models/dg/x.glb → ../tex/y.png）
  const relPrefix = relative(join(file, '..'), TEX_DIR).split('\\').join('/')
  for (const { im, name } of texFiles) {
    delete im.bufferView
    im.uri = `${relPrefix}/${name}`
    // 保留 mimeType 便于调试，但规范里 uri 与 mimeType 并存是允许的
  }

  json.bufferViews = outViews
  if (json.buffers?.[0]) json.buffers[0].byteLength = newBin.length

  const out = buildGlb(json, newBin)
  if (!DRY) writeFileSync(file, out)
  return { before: buf.length, after: DRY ? buf.length - (buf.length - out.length) : out.length, realAfter: out.length, tex: texFiles.length, views: [json.bufferViews.length] }
}

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) {
      if (f === 'tex') continue
      walk(p, out)
    } else if (f.endsWith('.glb')) out.push(p)
  }
  return out
}

if (!DRY) mkdirSync(TEX_DIR, { recursive: true })
let files = walk(ROOT)
// 路径归一化成正斜杠再匹配（Windows 下 join 产出反斜杠）
if (ONLY) files = files.filter((f) => f.split(/[\\/]/).join('/').includes(ONLY))

let before = 0
let after = 0
let n = 0
let skipped = 0
for (const f of files) {
  try {
    const r = extract(f)
    if (r.skip) {
      skipped++
      continue
    }
    n++
    before += r.before
    after += r.realAfter
    console.log(
      `${relative(ROOT, f).padEnd(28)} ${(r.before / 1024).toFixed(0).padStart(6)}KB → ${(r.realAfter / 1024).toFixed(0).padStart(6)}KB  贴图 ${r.tex} 张`,
    )
  } catch (e) {
    console.error(`FAIL ${relative(ROOT, f)}: ${e.message}`)
    process.exitCode = 1
  }
}
console.log(
  `\n${n} 个文件${DRY ? '（dry run，未写盘）' : '已改写'} | 跳过 ${skipped}（无内嵌贴图）`,
)
console.log(`GLB 合计 ${(before / 1048576).toFixed(1)} MB → ${(after / 1048576).toFixed(1)} MB（节省 ${(100 - (after / before) * 100).toFixed(0)}%）`)
console.log(`贴图目录: ${TEX_DIR}${DRY ? '（dry run 不创建）' : ''}`)

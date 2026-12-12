/**
 * 校验「贴图外置」没有动任何几何/材质（docs/59）。
 *
 * 指纹口径：
 *   · accessors —— 每个 accessor 实际字节的 sha1（与 bufferView 偏移无关，只认内容）
 *   · materials / nodes / meshes / scenes —— JSON 的 sha1
 *   · images —— 每张图**内容**的 sha1（改前从 BIN 取，改后从 uri 指向的文件取）
 *
 * 用法：
 *   node scripts/analyze/check-glb-untouched.mjs --baseline <out.json>   记录当前状态
 *   node scripts/analyze/check-glb-untouched.mjs --compare  <out.json>   对比
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, dirname } from 'node:path'

const ROOT = 'public/models'
const args = process.argv.slice(2)
const mode = args[0]
const file = args[1]
if (!mode || !file) {
  console.error('用法: --baseline <out.json> | --compare <out.json>')
  process.exit(2)
}

const sha1 = (b) => createHash('sha1').update(b).digest('hex').slice(0, 16)

function parseGlb(buf) {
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
  return { json, bin }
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

function fingerprint(path) {
  const buf = readFileSync(path)
  const { json, bin } = parseGlb(buf)
  // 每个 accessor 的字节（内容而非位置）
  const accs = (json.accessors ?? []).map((a) => {
    if (a.bufferView === undefined) return 'no-bv'
    const bv = json.bufferViews[a.bufferView]
    const start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0)
    const end = (bv.byteOffset ?? 0) + bv.byteLength
    return sha1(bin.subarray(start, end))
  })
  // 每张图的**内容**：内嵌取 BIN，外链读文件
  const imgs = (json.images ?? []).map((im) => {
    if (im.bufferView !== undefined) {
      const bv = json.bufferViews[im.bufferView]
      return sha1(bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength))
    }
    if (im.uri) {
      const p = join(dirname(path), im.uri.split('/').join('\\'))
      return existsSync(p) ? sha1(readFileSync(p)) : 'MISSING:' + im.uri
    }
    return 'no-src'
  })
  return {
    bytes: buf.length,
    accessors: sha1(JSON.stringify(accs)),
    accCount: accs.length,
    materials: sha1(JSON.stringify(json.materials ?? [])),
    nodes: sha1(JSON.stringify(json.nodes ?? [])),
    meshes: sha1(JSON.stringify(json.meshes ?? [])),
    scenes: sha1(JSON.stringify(json.scenes ?? [])),
    images: sha1(JSON.stringify(imgs)),
    imgCount: imgs.length,
    imgInline: (json.images ?? []).filter((i) => i.bufferView !== undefined).length,
    imgUri: (json.images ?? []).filter((i) => i.uri).length,
  }
}

const files = walk(ROOT)
const result = {}
for (const f of files) result[relative(ROOT, f)] = fingerprint(f)

if (mode === '--baseline') {
  writeFileSync(file, JSON.stringify(result, null, 1))
  const total = Object.values(result).reduce((a, r) => a + r.bytes, 0)
  console.log(`基线已记录 ${Object.keys(result).length} 个 GLB | 合计 ${(total / 1048576).toFixed(1)} MB`)
  console.log(`  内嵌贴图 ${Object.values(result).reduce((a, r) => a + r.imgInline, 0)} 份 → ${file}`)
  process.exit(0)
}

// --compare
const base = JSON.parse(readFileSync(file, 'utf8'))
let bad = 0
let totalBefore = 0
let totalAfter = 0
const sm = (x) => (x > 1e6 ? `${(x / 1048576).toFixed(1)}MB` : `${(x / 1024).toFixed(0)}KB`)
for (const [name, b] of Object.entries(base)) {
  const a = result[name]
  totalBefore += b.bytes
  if (!a) {
    console.log(`FAIL ${name}: 文件消失`)
    bad++
    continue
  }
  totalAfter += a.bytes
  const diffs = []
  for (const k of ['accessors', 'accCount', 'materials', 'nodes', 'meshes', 'scenes', 'images', 'imgCount'])
    if (a[k] !== b[k]) diffs.push(`${k}: ${b[k]} → ${a[k]}`)
  if (diffs.length) {
    console.log(`FAIL ${name}: ${diffs.join(' | ')}`)
    bad++
  } else if (b.imgInline > 0) {
    console.log(`OK   ${name.padEnd(28)} ${sm(b.bytes).padStart(8)} → ${sm(a.bytes).padStart(8)}  图 ${b.imgInline} 内嵌 → ${a.imgUri} 外链`)
  }
}
for (const name of Object.keys(result))
  if (!base[name]) {
    console.log(`FAIL 多出文件 ${name}`)
    bad++
  }
console.log(`\n${bad === 0 ? '全部一致：几何/材质/节点/贴图内容 零变化' : `${bad} 个文件不一致`}`)
console.log(`GLB 合计 ${sm(totalBefore)} → ${sm(totalAfter)}（节省 ${(100 - (totalAfter / totalBefore) * 100).toFixed(0)}%）`)
process.exit(bad === 0 ? 0 : 1)

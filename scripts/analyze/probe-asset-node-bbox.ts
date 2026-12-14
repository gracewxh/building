/**
 * 打印 glb 内某名字节点的本地包围盒（顶点乘到该节点局部系，不含父变换）。
 *
 *   npx tsx scripts/analyze/probe-asset-node-bbox.ts <glb> <name 正则>
 */
import { readFileSync } from 'node:fs'

const file = process.argv[2] ?? 'public/models/tile/tile-assets.glb'
const re = new RegExp(process.argv[3] ?? 'ridge_end')
const buf = readFileSync(file)
const jsonLen = buf.readUInt32LE(12)
const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'))
const bin = buf.subarray(20 + jsonLen + 8)
const f = (v: number[]) => v.map((x) => x.toFixed(3)).join(',')

const walk = (idx: number, path: string) => {
  const n = json.nodes[idx]
  const name = `${path}/${n.name ?? idx}`
  if (n.mesh !== undefined && re.test(n.name ?? '')) {
    const mn = [Infinity, Infinity, Infinity]
    const mx = [-Infinity, -Infinity, -Infinity]
    for (const prim of json.meshes[n.mesh].primitives) {
      const acc = json.accessors[prim.attributes.POSITION]
      const bv = json.bufferViews[acc.bufferView]
      const stride = bv.byteStride ?? 12
      const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0)
      for (let i = 0; i < acc.count; i++) {
        const o = base + i * stride
        const p = [bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)]
        for (let k = 0; k < 3; k++) {
          mn[k] = Math.min(mn[k], p[k])
          mx[k] = Math.max(mx[k], p[k])
        }
      }
    }
    console.log(`${name} T=${f(n.translation ?? [0, 0, 0])} min=${f(mn)} max=${f(mx)}`)
  }
  for (const c of n.children ?? []) walk(c, name)
}
for (const s of json.scenes[json.scene ?? 0].nodes) walk(s, '')

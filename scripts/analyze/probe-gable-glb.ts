/**
 * 山花板真值 glb 概览：网格名、顶点数、包围盒、材质。
 *
 *   npx tsx scripts/analyze/probe-gable-glb.ts "D:/桌面/ACA建筑古韵/山花板.glb"
 */
import { readFileSync } from 'node:fs'

const file = process.argv[2] ?? 'D:/桌面/ACA建筑古韵/山花板.glb'
const buf = readFileSync(file)
let off = 12
let json: any = null
let bin: Buffer | null = null
while (off < buf.length) {
  const len = buf.readUInt32LE(off)
  const type = buf.readUInt32LE(off + 4)
  const chunk = buf.subarray(off + 8, off + 8 + len)
  if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'))
  else if (type === 0x004e4942) bin = chunk
  off += 8 + len + ((4 - (len % 4)) % 4) * 0
  off += (4 - (len % 4)) % 4
}
const f = (v: number) => +v.toFixed(4)
console.log('meshes', json.meshes?.length, 'nodes', json.nodes?.length, 'materials', json.materials?.map((m: any) => m.name))
let total = 0
for (const n of json.nodes ?? []) {
  if (n.mesh === undefined) continue
  for (const prim of json.meshes[n.mesh].primitives) {
    const acc = json.accessors[prim.attributes.POSITION]
    const mn = acc.min, mx = acc.max
    total += acc.count
    console.log(`node ${n.name} verts ${acc.count} tris ${(json.accessors[prim.indices]?.count ?? 0) / 3} min ${mn?.map(f)} max ${mx?.map(f)}`)
  }
}
console.log('total verts', total)

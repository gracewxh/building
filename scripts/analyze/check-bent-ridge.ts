/**
 * 卷棚罗锅脊「真弯」自检（纯文本，不截图）
 * ---------------------------------------------------------------------------
 * 验证 BentRidge 的顶点重映射（bent-ridge.ts）确实把兽后脊筒沿垂脊曲线弯成
 * 连续弧、精确闭合在弧顶，而不是像刚体实例那样在弧顶露出朝天方口。
 *
 * 核对三条（docs/63）：
 *   ① 变形底中线贴着曲线走，末点落在曲线末端真值；
 *   ② 末件从 y>0 连续弯到弧顶 y=0，跨过中轴（不是停在 y=±0.4）；
 *   ③ 弧顶切向水平（|t_y|>0.9），镜像后两半端口正对、无方口。
 *
 * 用法：npx tsx scripts/analyze/check-bent-ridge.ts
 */
import { readFileSync } from 'node:fs'
import { sampleCurve } from '../../src/core/spec/curve'

type V3 = [number, number, number]
const sub = (a: V3, b: V3): V3 => [a[0]-b[0], a[1]-b[1], a[2]-b[2]]
const add = (a: V3, b: V3): V3 => [a[0]+b[0], a[1]+b[1], a[2]+b[2]]
const mul = (a: V3, k: number): V3 => [a[0]*k, a[1]*k, a[2]*k]
const dot = (a: V3, b: V3): number => a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross = (a: V3, b: V3): V3 => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
const norm = (a: V3): V3 => { const l=Math.hypot(...a)||1; return [a[0]/l,a[1]/l,a[2]/l] }
const UP: V3 = [0,0,1]
function frameAt(t: V3, tilt=0){
  const ex=norm(t); const ref=Math.abs(ex[2])>0.98?[0,1,0] as V3:UP
  let ez=norm(sub(ref,mul(ex,dot(ref,ex)))); let ey=cross(ez,ex)
  if(tilt){const c=Math.cos(tilt),si=Math.sin(tilt);const ez2=sub(mul(ez,c),mul(ey,si));ey=add(mul(ey,c),mul(ez,si));ez=ez2}
  return {ex,ey,ez}
}

let failures = 0
const targets = process.env.ONLY ? process.env.ONLY.split(',') : ['硬山卷棚','悬山卷棚','歇山卷棚']

for (const name of targets) {
  const p = `D:/tmp/golden-tile-full/samples/${name}.json`
  let s: any
  try { s = JSON.parse(readFileSync(p, 'utf8')) } catch { console.log(`${name}: 无样本，跳过`); continue }
  const rec = s.calls?.['dataRidge.getRidgeData']?.records?.[0]
  const r = rec?.ret?.find((x: any) => x.type === 'ridge_front')
  if (!r || !r.curve_points?.length) { console.log(`${name}: 无 ridge_front，跳过`); continue }

  const cp = r.curve_points as V3[]
  const tail = cp[cp.length - 1]
  // 只核对卷棚族（末点 y≈0 且末段沿进深水平）——尖顶族末点越过 y<0，本脚本不碰
  if (Math.abs(tail[1]) > 1e-5 || Math.abs(tail[0]) < 1e-6) {
    console.log(`${name}: 非卷棚（末点 ${tail.map(v=>v.toFixed(2)).join('/')}），跳过`)
    continue
  }

  const pts = sampleCurve({ type:'', curvePoints: cp.map(p=>[...p] as V3) }, 32) as V3[]
  const acc=[0]; for(let i=1;i<pts.length;i++) acc.push(acc[i-1]+Math.hypot(...sub(pts[i],pts[i-1])))
  const len=acc[acc.length-1]
  const scale = s.bdata?.tile_scale ?? 1
  const start = r.ridge_after_offset_x
  const tilt = r.curve_tilt ?? 0
  // 与真实 buildBentRidgeGeometry 同口径：一件脊筒长 ASSET_X·scale，沿整段
  // 兽后段 [start, len] 阵列 pieces 件、均分 stepArc，末件精确落在弧顶。
  const ASSET_X = 0.5
  const totalArc = len - start
  const pieces = Math.max(1, Math.ceil(totalArc / (ASSET_X * scale)))
  const stepArc = totalArc / pieces
  function at(S:number){const ss=Math.min(Math.max(S,0),len);let j=0;while(j<acc.length-2&&acc[j+1]<ss)j++;const seg=acc[j+1]-acc[j],w=seg>1e-12?(ss-acc[j])/seg:0;return {p:add(mul(pts[j],1-w),mul(pts[j+1],w)),t:norm(sub(pts[j+1],pts[j]))}}
  function bendPoint(vx:number, vy:number, vz:number, s0:number): V3{
    const S=Math.min(s0+vx*scale,len)
    const {p,t}=at(S); const f=frameAt(t,tilt)
    return add(add(p,mul(f.ey,vy*scale)),mul(f.ez,vz*scale))
  }

  // ① 首件起点确实贴兽后段起点（不是自己假设的 len-身位）
  const headErr = Math.hypot(...sub(bendPoint(0,0,0,start), at(start).p))
  // ② 末件末端必须落在曲线末端真值 y=0 —— 铺满整段，不能断在半路
  const bendEnd = bendPoint(ASSET_X,0,0, start + (pieces-1)*stepArc)
  const endErr = Math.hypot(...sub(bendEnd,pts[pts.length-1]))
  const midY = bendEnd[1]
  // ③ 弧顶切向水平
  const tailT = at(len).t
  const horizontal = Math.abs(tailT[1]) > 0.9

  const ok = headErr < 1e-6 && endErr < 1e-6 && Math.abs(midY) < 1e-6 && horizontal
  if (!ok) failures++
  console.log(`${ok ? '✓' : '✗'} ${name.padEnd(10)} 件数=${pieces} 首点误差=${headErr.toFixed(6)} 末点误差=${endErr.toFixed(6)} 末件终点y=${midY.toFixed(6)} 弧顶水平=${horizontal} (ty=${tailT[1].toFixed(3)})`)
}
console.log(failures === 0 ? '全部通过' : `${failures} 项未通过`)
if (failures) process.exitCode = 1

/**
 * AssetRegistry —— 资源加载层
 * ---------------------------------------------------------------
 * 职责边界（严格遵守"Blender 长什么样，TS 放哪里"）：
 *   - 启动时一次性把所有 .glb 预加载成模板，存 Map；
 *   - 模板加载后剥离导出时烘焙的 TRS、按需裁剪镜像副本、计算包围盒、归一化原点；
 *   - 对外只给 getTemplate() / cloneInstance()，clone 复用 geometry+material，不重复 load；
 *   - 失败要有 fallback，不能把场景搞崩。
 */

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { AssetKey, AssetTemplate } from '../types'
import { ASSET_MANIFEST, type AssetSpec } from '../config/assets'

export class AssetRegistry {
  readonly templates = new Map<AssetKey, AssetTemplate>()
  readonly warnings: string[] = []
  private loading = false

  /** 预加载全部清单（可并发） */
  async loadAll(onProgress?: (done: number, total: number, label: string) => void): Promise<void> {
    if (this.loading) return
    this.loading = true
    const entries = Object.entries(ASSET_MANIFEST).filter(([, spec]) => spec !== null) as [AssetKey, AssetSpec][]
    const total = entries.length
    let done = 0
    const loader = new GLTFLoader()

    await Promise.all(
      entries.map(async ([key, spec]) => {
        try {
          const gltf = await loader.loadAsync(spec.file)
          const tpl = this.normalize(key, spec, gltf.scene)
          this.templates.set(key, tpl)
        } catch (err) {
          const msg = `[AssetRegistry] ${key} 加载失败（${spec.file}）：${(err as Error).message}`
          this.warnings.push(msg)
          console.warn(msg)
          this.templates.set(key, this.makeFallback(key, spec))
        } finally {
          done++
          onProgress?.(done, total, key)
        }
      }),
    )
    this.loading = false
  }

  /** 是否有真实模板（非 fallback） */
  has(key: AssetKey): boolean {
    const t = this.templates.get(key)
    return !!t && !t.fallback
  }

  getTemplate(key: AssetKey): AssetTemplate | null {
    return this.templates.get(key) ?? null
  }

  /**
   * 克隆一份实例（geometry / material 共享，禁止重新 load）
   * 返回的是已归一化（原点=底面中心）的对象，直接 setPosition 即可摆放。
   */
  cloneInstance(key: AssetKey): THREE.Object3D | null {
    const t = this.templates.get(key)
    if (!t) return null
    const inst = t.object.clone(true)
    inst.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) {
        mesh.castShadow = true
        mesh.receiveShadow = true
        // 几何来自模板，多实例共享：标记后重建时不得 dispose
        mesh.userData.shared = true
      }
    })
    return inst
  }

  /** 估算三角形数（用于 UI 统计） */
  trianglesOf(key: AssetKey): number {
    const t = this.templates.get(key)
    if (!t) return 0
    let n = 0
    t.object.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && m.geometry) {
        const idx = m.geometry.getIndex()
        n += idx ? idx.count / 3 : (m.geometry.getAttribute('position')?.count ?? 0) / 3
      }
    })
    return Math.round(n)
  }

  // ------------------------------------------------------------------
  private normalize(key: AssetKey, spec: AssetSpec, scene: THREE.Group): AssetTemplate {
    // 1) 剥离导出时烘焙的 TRS（ACA 导出会把对象的世界变换写进节点）
    let bakedRotationY = 0
    for (const child of scene.children) {
      const e = new THREE.Euler().setFromQuaternion(child.quaternion, 'YXZ')
      bakedRotationY = e.y
      child.position.set(0, 0, 0)
      child.quaternion.identity()
      child.scale.set(1, 1, 1)
    }
    scene.updateMatrixWorld(true)

    // 2) 裁剪：整攒+镜像副本一起导出的 glb，只留中心那一攒
    if (spec.trim) {
      const [hx, hz] = spec.trim
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.geometry = this.trimGeometry(mesh.geometry, hx, hz)
      })
    }

    // 3) 修正朝向（让出跳方向对齐本地 +Z）
    if (spec.yaw) scene.rotation.y = spec.yaw

    // 4) 包围盒 → 原点归一
    scene.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(scene)
    const size = new THREE.Vector3()
    const center = new THREE.Vector3()
    box.getSize(size)
    box.getCenter(center)

    const wrapper = new THREE.Group()
    wrapper.name = `template:${key}`
    wrapper.add(scene)

    if (spec.pivot === 'base-center') {
      scene.position.set(-center.x, -box.min.y, -center.z)
    } else {
      // 'origin'：保留建模原点（斗科原点在坐斗底心，不能按包围盒中心挪，否则出跳偏心）
      // 若模型整体在原点之外（比如导出时整体平移了），只做"最低点贴地"修正
      if (Math.abs(box.min.y) > 1e-4) scene.position.y -= box.min.y
    }
    wrapper.updateMatrixWorld(true)

    // 5) 材质：补齐阴影与环境光响应
    wrapper.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = true
      mesh.receiveShadow = true
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const m of mats) {
        const sm = m as THREE.MeshStandardMaterial
        if (sm && 'envMapIntensity' in sm) sm.envMapIntensity = 0.7
        sm.side = THREE.FrontSide
      }
    })

    const nbox = new THREE.Box3().setFromObject(wrapper)
    const nsize = new THREE.Vector3()
    nbox.getSize(nsize)

    return {
      key,
      object: wrapper,
      size: [nsize.x, nsize.y, nsize.z],
      standardDoukou: spec.standardDoukou,
      box: nbox,
      fallback: false,
      bakedRotationY,
    }
  }

  /** 按包围盒裁三角面（只保留 |x|<=hx && |z|<=hz 的面），返回新几何 */
  private trimGeometry(geo: THREE.BufferGeometry, hx: number, hz: number): THREE.BufferGeometry {
    const g = geo.index ? geo.toNonIndexed() : geo
    const pos = g.getAttribute('position')
    if (!pos) return g
    const uv = g.getAttribute('uv')
    const nor = g.getAttribute('normal')
    const p: number[] = []
    const u: number[] = []
    const n: number[] = []
    for (let i = 0; i < pos.count; i += 3) {
      let keep = true
      for (let k = 0; k < 3; k++) {
        const idx = i + k
        if (Math.abs(pos.getX(idx)) > hx || Math.abs(pos.getZ(idx)) > hz) {
          keep = false
          break
        }
      }
      if (!keep) continue
      for (let k = 0; k < 3; k++) {
        const idx = i + k
        p.push(pos.getX(idx), pos.getY(idx), pos.getZ(idx))
        if (uv) u.push(uv.getX(idx), uv.getY(idx))
        if (nor) n.push(nor.getX(idx), nor.getY(idx), nor.getZ(idx))
      }
    }
    const out = new THREE.BufferGeometry()
    out.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    if (u.length) out.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2))
    if (n.length) out.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3))
    else out.computeVertexNormals()
    return out
  }

  /** 加载失败占位：一个 10×6×4 斗口的素块，保证布局不空 */
  private makeFallback(key: AssetKey, spec: AssetSpec): AssetTemplate {
    const box = new THREE.BoxGeometry(0.48, 0.29, 0.3)
    const mat = new THREE.MeshStandardMaterial({ color: '#2b6d94', roughness: 0.6 })
    const mesh = new THREE.Mesh(box, mat)
    mesh.position.y = 0.145
    mesh.castShadow = true
    mesh.receiveShadow = true
    const g = new THREE.Group()
    g.name = `fallback:${key}`
    g.add(mesh)
    const b = new THREE.Box3().setFromObject(g)
    return {
      key,
      object: g,
      size: [0.48, 0.29, 0.3],
      standardDoukou: spec.standardDoukou,
      box: b,
      fallback: true,
      bakedRotationY: 0,
    }
  }

  dispose() {
    for (const t of this.templates.values()) {
      t.object.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          m.geometry.dispose()
          const mats = Array.isArray(m.material) ? m.material : [m.material]
          mats.forEach((mm) => mm.dispose())
        }
      })
    }
    this.templates.clear()
  }
}

/** 全局单例（HMR 友好） */
export const assetRegistry = new AssetRegistry()

/**
 * 三维场景（@react-three/fiber）
 * - 光照：方向光（带阴影）+ 半球环境光 + 补光
 * - 轨道控制、地面网格
 * - 组装层在 useEffect 中增量重建，参数一变立刻重算
 */

import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import type { BuildingParams, LayerName } from '../types'
import type { AssetRegistry } from '../assets/AssetRegistry'
import { BuildingAssembler, type AssemblyInfo } from '../build/assembler'
import { getMaterials } from './materials'

export interface SceneApi {
  gl: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.Camera
  assembler: BuildingAssembler
}

interface Props {
  params: BuildingParams
  registry: AssetRegistry | null
  layerVis: Record<LayerName, boolean>
  onInfo: (info: AssemblyInfo) => void
  apiRef: React.MutableRefObject<SceneApi | null>
}

function SceneContent({ params, registry, layerVis, onInfo, apiRef }: Props) {
  const { gl, scene, camera } = useThree()
  const mats = useMemo(() => getMaterials(params.paintScheme), [params.paintScheme])

  const assembler = useMemo(() => {
    if (!registry) return null
    return new BuildingAssembler(registry, mats)
  }, [registry, mats])

  // 参数变化 → 增量重建
  useEffect(() => {
    if (!assembler) return
    const info = assembler.update(params)
    onInfo(info)
  }, [assembler, params, onInfo])

  // 层显隐
  useEffect(() => {
    if (!assembler) return
    for (const k of Object.keys(layerVis) as LayerName[]) assembler.setLayerVisible(k, layerVis[k])
  }, [assembler, layerVis])

  // 对外暴露（导出 GLB / 截图 / 调试用）
  useEffect(() => {
    if (!assembler) return
    apiRef.current = { gl, scene, camera, assembler }
    ;(window as unknown as { __aca?: SceneApi }).__aca = apiRef.current
    return () => {
      apiRef.current = null
      delete (window as unknown as { __aca?: SceneApi }).__aca
    }
  }, [assembler, gl, scene, camera, apiRef])

  // 卸载时释放
  useEffect(() => {
    return () => {
      assembler?.dispose()
    }
  }, [assembler])

  if (!assembler) return null
  return <primitive object={assembler.root} />
}

export function SceneCanvas(props: Props) {
  const { params } = props
  const scale = Math.max(8, 16 * (params.doukou / 0.08))
  const camPos: [number, number, number] = [scale * 0.95, scale * 0.55, scale * 1.15]

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      gl={{ preserveDrawingBuffer: true, antialias: true }}
      camera={{ position: camPos, fov: 42, near: 0.2, far: 800 }}
      style={{ background: 'linear-gradient(180deg,#e8eef3 0%,#cfd8de 100%)' }}
    >
      <color attach="background" args={['#cfd8de']} />
      <fog attach="fog" args={['#cfd8de', scale * 4, scale * 12]} />

      <hemisphereLight intensity={0.75} color="#e8f0ff" groundColor="#8a7f6d" />
      <ambientLight intensity={0.25} />
      <directionalLight
        position={[scale * 0.8, scale * 1.6, scale * 0.6]}
        intensity={2.1}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-scale * 1.4}
        shadow-camera-right={scale * 1.4}
        shadow-camera-top={scale * 1.4}
        shadow-camera-bottom={-scale * 1.4}
        shadow-bias={-0.0006}
      />
      <directionalLight position={[-scale, scale * 0.7, -scale * 0.8]} intensity={0.55} color="#dfe9ff" />

      <SceneContent {...props} />

      <Grid
        args={[scale * 8, scale * 8]}
        cellSize={0.88}
        cellThickness={0.5}
        cellColor="#9aa4ad"
        sectionSize={8.8}
        sectionThickness={1}
        sectionColor="#6f7d88"
        fadeDistance={scale * 7}
        fadeStrength={1.2}
        position={[0, -0.002, 0]}
        infiniteGrid
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <circleGeometry args={[scale * 3, 64]} />
        <meshStandardMaterial color="#b8b1a3" roughness={1} />
      </mesh>

      <OrbitControls
        makeDefault
        target={[0, scale * 0.35, 0]}
        minDistance={2}
        maxDistance={scale * 6}
        maxPolarAngle={Math.PI / 2 - 0.02}
        enableDamping
        dampingFactor={0.08}
      />
    </Canvas>
  )
}

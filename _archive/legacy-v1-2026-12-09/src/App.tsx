/**
 * App：参数状态 → 场景重建 → 右侧控制面板
 * 参数变化走 useCallback + 浅合并，避免整对象替换导致全量重建
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { BuildingParams, LayerName } from './types'
import { DEFAULT_PARAMS } from './core/modulus'
import { assetRegistry } from './assets/AssetRegistry'
import { SceneCanvas, type SceneApi } from './scene/SceneCanvas'
import { ControlPanel } from './ui/ControlPanel'
import { Toolbar } from './ui/Toolbar'
import { LAYER_ORDER, type AssemblyInfo } from './build/assembler'
import { ROOF_LABEL } from './config/consts'

export default function App() {
  const [params, setParams] = useState<BuildingParams>({ ...DEFAULT_PARAMS })
  const [info, setInfo] = useState<AssemblyInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState('正在预加载模型…')
  const [toast, setToast] = useState('')
  const [warnings, setWarnings] = useState<string[]>([])
  const [ready, setReady] = useState(false)
  const [layerVis, setLayerVis] = useState<Record<LayerName, boolean>>(() =>
    Object.fromEntries(LAYER_ORDER.map((l) => [l, true])) as Record<LayerName, boolean>,
  )
  const apiRef = useRef<SceneApi | null>(null)

  // 预加载 .glb（只加载一次，参数变化不再触网）
  useEffect(() => {
    let alive = true
    assetRegistry.loadAll((done, total, label) => {
      if (alive) setProgress(`加载模板 ${done}/${total} · ${label}`)
    }).then(() => {
      if (!alive) return
      setWarnings([...assetRegistry.warnings])
      setLoading(false)
      setReady(true)
    })
    return () => {
      alive = false
    }
  }, [])

  const patch = useCallback((p: Partial<BuildingParams>) => {
    setParams((prev) => ({ ...prev, ...p }))
  }, [])

  const onInfo = useCallback((i: AssemblyInfo) => setInfo(i), [])

  const toggleLayer = useCallback((l: LayerName) => {
    setLayerVis((prev) => ({ ...prev, [l]: !prev[l] }))
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 4200)
    return () => clearTimeout(t)
  }, [toast])

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="mark">ACA</span>
          <div>
            <h1>筑韵古建 · Web 程序化生成器</h1>
            <p>
              清代北方官式 · {ROOF_LABEL[params.roofType]}
              {params.ridgeForm === 'juanpeng' ? '卷棚' : ''} · 斗口 {(params.doukou * 1000).toFixed(0)} mm ·{' '}
              {params.bayCount} 开间
            </p>
          </div>
        </div>
        <Toolbar
          apiRef={apiRef}
          loading={loading}
          progress={progress}
          onReset={() => setParams({ ...DEFAULT_PARAMS })}
          toast={toast}
          setToast={setToast}
        />
      </header>

      <main className="stage">
        {ready && (
          <SceneCanvas
            params={params}
            registry={assetRegistry}
            layerVis={layerVis}
            onInfo={onInfo}
            apiRef={apiRef}
          />
        )}
        {loading && (
          <div className="splash">
            <div className="splash-inner">
              <div className="spin" />
              <strong>ACA 筑韵古建</strong>
              <span>{progress}</span>
              <small>Blender 负责"长什么样"，TypeScript 负责"放哪里"</small>
            </div>
          </div>
        )}
        <div className="legend">
          <div>
            <b>举架</b> 檐步 {params.liftRatios[0]} · 脊步 {params.liftRatios[params.liftRatios.length - 1]}
          </div>
          <div>
            <b>翼角</b> 出冲 {params.flare} 斗口 · 起翘 {params.lift} 斗口
          </div>
          <div>
            <b>攒当</b> 11 斗口 = {(11 * params.doukou).toFixed(2)} m
          </div>
        </div>
      </main>

      <aside className="side">
        <ControlPanel
          params={params}
          patch={patch}
          info={info}
          layerVis={layerVis}
          toggleLayer={toggleLayer}
          warnings={warnings}
        />
      </aside>
    </div>
  )
}

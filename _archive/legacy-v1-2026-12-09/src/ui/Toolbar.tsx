import type { SceneApi } from '../scene/SceneCanvas'
import { exportGlb, screenshot } from '../scene/exporters'

interface Props {
  apiRef: React.MutableRefObject<SceneApi | null>
  loading: boolean
  progress: string
  onReset: () => void
  toast: string
  setToast: (s: string) => void
}

export function Toolbar({ apiRef, loading, progress, onReset, toast, setToast }: Props) {
  const doGlb = async () => {
    if (!apiRef.current) return
    setToast('正在导出 GLB…')
    try {
      const msg = await exportGlb(apiRef.current)
      setToast(msg)
    } catch (e) {
      console.error(e)
      setToast(`导出失败：${(e as Error).message}`)
    }
  }
  const doShot = () => {
    if (!apiRef.current) return
    setToast(screenshot(apiRef.current))
  }

  return (
    <div className="toolbar">
      <button onClick={doGlb} disabled={loading || !apiRef.current}>
        导出 GLB
      </button>
      <button onClick={doShot} disabled={loading || !apiRef.current}>
        截图 PNG
      </button>
      <button onClick={onReset} className="ghost">
        重置参数
      </button>
      <div className="spacer" />
      {loading && <span className="loading">{progress}</span>}
      {toast && <span className="toast">{toast}</span>}
    </div>
  )
}

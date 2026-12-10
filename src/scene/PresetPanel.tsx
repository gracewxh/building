/**
 * 参数预设面板
 * ---------------------------------------------------------------------------
 * 把当前编辑状态（BData + 建筑样例）存到 localStorage，支持：
 *   · 保存 / 载入 / 删除多个方案
 *   · 导出 / 导入 JSON 文件（跨设备分享、版本对比）
 *
 * 只存参数，不存 golden 数据；预设与源码解耦，删掉本组件不影响生成器。
 */
import { useRef, useState } from 'react'
import type { BData } from '../core/spec'

const KEY = 'aca-presets-v1'

interface SavedPreset {
  id: string
  name: string
  presetId: string
  params: BData
  savedAt: string
}

function readAll(): SavedPreset[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? (arr as SavedPreset[]) : []
  } catch {
    return []
  }
}

export function PresetPanel({
  params,
  presetId,
  onLoad,
}: {
  params: BData
  presetId: string
  /** 载入预设：同时恢复建筑样例与参数 */
  onLoad: (params: BData, presetId: string) => void
}) {
  const [name, setName] = useState('')
  const [list, setList] = useState<SavedPreset[]>(readAll)
  const [msg, setMsg] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const persist = (next: SavedPreset[]) => {
    setList(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      setMsg('浏览器存储不可用，本次仅保留在当前页面')
    }
  }

  const save = () => {
    const nm =
      name.trim() ||
      `方案 ${new Date().toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`
    const item: SavedPreset = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: nm,
      presetId,
      params: { ...params },
      savedAt: new Date().toISOString(),
    }
    persist([item, ...list].slice(0, 24))
    setName('')
    setMsg(`已保存「${nm}」`)
  }

  const exportJson = () => {
    const text = JSON.stringify({ presetId, params }, null, 2)
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `aca-${name.trim() || 'params'}.json`
    a.click()
    URL.revokeObjectURL(url)
    setMsg('已导出当前参数 JSON')
  }

  const importJson = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0]
    if (!file) return
    try {
      const data = JSON.parse(await file.text())
      if (!data.params || typeof data.params !== 'object') throw new Error('缺少 params 字段')
      onLoad(data.params as BData, typeof data.presetId === 'string' ? data.presetId : 'single')
      setMsg(`已导入「${file.name}」`)
    } catch (err) {
      setMsg(`导入失败：${err instanceof Error ? err.message : '格式错误'}`)
    }
    ev.target.value = ''
  }

  return (
    <section className="sec">
      <div className="sec-head">参数预设</div>
      <div className="sec-body">
        <div className="row">
          <input
            className="preset-name"
            placeholder="方案名称（留空自动命名）"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <button className="preset-act" onClick={save} title="保存当前参数">
            保存
          </button>
        </div>

        {list.length > 0 ? (
          <div className="preset-list">
            {list.map((it) => (
              <div className="preset-item" key={it.id}>
                <button
                  className="preset-load"
                  onClick={() => {
                    onLoad({ ...it.params }, it.presetId)
                    setMsg(`已载入「${it.name}」`)
                  }}
                  title="载入该方案"
                >
                  {it.name}
                </button>
                <span className="pmeta">
                  {it.presetId === 'single' ? '单体' : it.presetId}
                </span>
                <button
                  className="preset-del"
                  onClick={() => {
                    persist(list.filter((x) => x.id !== it.id))
                    setMsg('已删除')
                  }}
                  title="删除"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="hint">尚无保存的方案</div>
        )}

        <div className="btn-row">
          <button onClick={exportJson}>导出 JSON</button>
          <button onClick={() => fileRef.current?.click()}>导入 JSON</button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={importJson}
        />
        {msg && <div className="hint">{msg}</div>}
      </div>
    </section>
  )
}

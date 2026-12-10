/**
 * 导出：GLB / 截图
 * 全部走浏览器内存，不落服务器
 */

import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { SceneApi } from './SceneCanvas'

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export async function exportGlb(api: SceneApi, filename = 'aca-building'): Promise<string> {
  const exporter = new GLTFExporter()
  const root = api.assembler.root
  const data = await new Promise<ArrayBuffer | object>((resolve, reject) => {
    try {
      exporter.parse(
        root,
        (res) => resolve(res as ArrayBuffer | object),
        (err) => reject(err),
        { binary: true, onlyVisible: true },
      )
    } catch (e) {
      reject(e)
    }
  })
  if (data instanceof ArrayBuffer) {
    download(new Blob([data], { type: 'model/gltf-binary' }), `${filename}.glb`)
    return `已导出 ${filename}.glb（${(data.byteLength / 1024 / 1024).toFixed(2)} MB）`
  }
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
  download(blob, `${filename}.gltf`)
  return `InstancedMesh 不支持二进制导出，已回退为 ${filename}.gltf`
}

export function screenshot(api: SceneApi, filename = 'aca-building'): string {
  api.gl.render(api.scene, api.camera)
  const url = api.gl.domElement.toDataURL('image/png')
  const a = document.createElement('a')
  a.href = url
  a.download = `${filename}.png`
  a.click()
  return '已保存截图 PNG'
}

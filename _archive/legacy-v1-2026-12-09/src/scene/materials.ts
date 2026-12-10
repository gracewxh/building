/**
 * 材质库（单例，贴图为程序化生成）
 * 所有 map 默认 repeat(1,1)，配合 MeshBuilder 的"1 纹理 = 1 米"自动 UV；
 * 额枋/隔扇等需要"整段一张图"的构件，由 builder 显式写 0..1 的 UV。
 */

import * as THREE from 'three'
import {
  makeBrickTexture,
  makeCaihuaTexture,
  makeGroundTexture,
  makeLatticeTexture,
  makePlasterTexture,
  makeStoneTexture,
  makeTileTexture,
  makeWoodTexture,
} from '../textures/procedural'
import type { PaintScheme } from '../types'

export interface MaterialLib {
  stone: THREE.MeshStandardMaterial
  stoneDark: THREE.MeshStandardMaterial
  granite: THREE.MeshStandardMaterial
  brick: THREE.MeshStandardMaterial
  plaster: THREE.MeshStandardMaterial
  wood: THREE.MeshStandardMaterial
  woodDark: THREE.MeshStandardMaterial
  paintRed: THREE.MeshStandardMaterial
  gold: THREE.MeshStandardMaterial
  caihua: THREE.MeshStandardMaterial
  dougong: THREE.MeshStandardMaterial
  tile: THREE.MeshStandardMaterial
  tileGray: THREE.MeshStandardMaterial
  ridge: THREE.MeshStandardMaterial
  rafter: THREE.MeshStandardMaterial
  flyRafter: THREE.MeshStandardMaterial
  sheathing: THREE.MeshStandardMaterial
  lattice: THREE.MeshStandardMaterial
  ground: THREE.MeshStandardMaterial
  scheme: PaintScheme
}

let cache: MaterialLib | null = null

export function getMaterials(scheme: PaintScheme = 'hexicaihua'): MaterialLib {
  if (cache && cache.scheme === scheme) return cache

  const stoneTex = makeStoneTexture('#b6ae9d')
  const graniteTex = makeStoneTexture('#9a9a94')
  const brickTex = makeBrickTexture()
  const plasterTex = makePlasterTexture()
  const woodTex = makeWoodTexture('#8d3b2f')
  const woodDarkTex = makeWoodTexture('#5c2c21')
  const caihuaTex = makeCaihuaTexture(scheme)
  const tileTex = makeTileTexture('yellow')
  const tileGrayTex = makeTileTexture('gray')
  const latticeTex = makeLatticeTexture()
  const groundTex = makeGroundTexture()

  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)

  const lib: MaterialLib = {
    scheme,
    stone: std({ map: stoneTex, roughness: 0.92, metalness: 0.02 }),
    stoneDark: std({ map: stoneTex, color: '#9c9484', roughness: 0.95 }),
    granite: std({ map: graniteTex, roughness: 0.88 }),
    brick: std({ map: brickTex, roughness: 0.95 }),
    plaster: std({ map: plasterTex, roughness: 1 }),
    wood: std({ map: woodTex, roughness: 0.72 }),
    woodDark: std({ map: woodDarkTex, roughness: 0.8 }),
    paintRed: std({ color: '#8f2f22', roughness: 0.55, metalness: 0.05 }),
    gold: std({ color: '#c9a24a', roughness: 0.35, metalness: 0.65 }),
    caihua: std({ map: caihuaTex, roughness: 0.58, metalness: 0.08 }),
    dougong: std({ color: '#1f5f8b', roughness: 0.55, metalness: 0.08 }),
    tile: std({ map: tileTex, roughness: 0.42, metalness: 0.12, side: THREE.DoubleSide }),
    tileGray: std({ map: tileGrayTex, roughness: 0.8, side: THREE.DoubleSide }),
    ridge: std({ color: '#c99a2e', roughness: 0.4, metalness: 0.18 }),
    rafter: std({ color: '#8f3a2b', roughness: 0.7 }),
    flyRafter: std({ color: '#7d2f24', roughness: 0.7 }),
    sheathing: std({ map: woodDarkTex, color: '#7a6a58', roughness: 0.85, side: THREE.DoubleSide }),
    lattice: std({ map: latticeTex, roughness: 0.6, side: THREE.DoubleSide }),
    ground: std({ map: groundTex, roughness: 1 }),
  }

  cache = lib
  return lib
}

/** 释放材质与贴图（HMR/切换配色时调用） */
export function disposeMaterials() {
  if (!cache) return
  for (const v of Object.values(cache)) {
    if (v instanceof THREE.Material) {
      const m = v as THREE.MeshStandardMaterial
      m.map?.dispose()
      m.dispose()
    }
  }
  cache = null
}

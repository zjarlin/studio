/**
 * three + GLTFExporter 的 Node 端导出 harness。
 *
 * 坑：GLTFExporter 的二进制路径要 FileReader，Node 没有，必须补 polyfill。
 * 用法：
 *   import { exportGlb, THREE } from './.tools/glb-export.mjs'
 *   await exportGlb('/abs/out.glb', (THREE) => { ... 往 scene 里 add mesh ... })
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.() })
  }
  readAsDataURL(blob) {
    blob.arrayBuffer().then((b) => {
      this.result = `data:${blob.type};base64,${Buffer.from(b).toString('base64')}`
      this.onloadend?.()
    })
  }
}

// three 的落点不写死绝对路径：本仓库会被整体复制改名，路径也不同。
// 解析顺序：`APP_UI_NODE_MODULES`（显式覆盖）→ 相对本文件的 `<repo>/ui/node_modules`
// （本文件在 studio/packages/biz/scada/scada-resource/.tools/：向上 5 级到 studio/，第 6 级到仓库根）。
const uiNodeModules = await (async () => {
  if (process.env.APP_UI_NODE_MODULES) return path.resolve(process.env.APP_UI_NODE_MODULES)
  const { fileURLToPath } = await import('node:url')
  const here = path.dirname(fileURLToPath(import.meta.url))
  return path.resolve(here, '../../../../../../ui/node_modules')
})()
const threeDir = path.join(uiNodeModules, 'three')
const threeModule = path.join(threeDir, 'build/three.module.js')
const gltfExporter = path.join(threeDir, 'examples/jsm/exporters/GLTFExporter.js')
if (!fs.existsSync(threeModule)) {
  throw new Error(`找不到 three：${threeModule}\n先跑 \`bun install\`（仓库根），或设 APP_UI_NODE_MODULES 指向含 three 的 node_modules`)
}

// `export * as THREE from …` 的说明符必须是字面量，不能拼路径 —— 所以走动态 import + 具名导出。
const three = await import(pathToFileURL(threeModule).href)
export { three as THREE }
const { GLTFExporter } = await import(pathToFileURL(gltfExporter).href)

/** 建场景 → 由 build() 填充 → 导出二进制 glb，返回字节数。 */
export async function exportGlb(file, build) {
  const THREE = await import(pathToFileURL(threeModule).href)
  const scene = new THREE.Scene()
  build(scene, THREE)
  scene.updateMatrixWorld(true)
  const out = await new GLTFExporter().parseAsync(scene, { binary: true })
  const buf = Buffer.from(out)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, buf)
  return buf.length
}

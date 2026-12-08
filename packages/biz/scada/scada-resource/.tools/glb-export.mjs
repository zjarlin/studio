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
import { fileURLToPath, pathToFileURL } from 'node:url'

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

// three 的落点交给模块解析：bun workspaces（hoisted）把它装在仓库根，本包没有自己的
// `node_modules`。不要拼 `<repo>/ui/node_modules/...` —— 那个目录在 hoisted 布局下没有 three，
// 写死只会让本 harness 在每台机器上都抛「找不到 three」。`import.meta.resolve` 跟随 exports
// 与目录链，仓整体复制改名也不用改这里。
function resolveOrThrow(specifier) {
  try {
    return fileURLToPath(import.meta.resolve(specifier))
  } catch (cause) {
    throw new Error(
      `找不到 ${specifier}：先在仓库根跑 \`bun install\`（three 是宿主的运行时依赖）`,
      { cause }
    )
  }
}
const threeModule = resolveOrThrow('three')
const gltfExporter = resolveOrThrow('three/examples/jsm/exporters/GLTFExporter.js')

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

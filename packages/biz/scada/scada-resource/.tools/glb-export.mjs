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

export * as THREE from '/home/zjarlin/projects/water-treatment/ui/node_modules/three/build/three.module.js'
const { GLTFExporter } = await import('/home/zjarlin/projects/water-treatment/ui/node_modules/three/examples/jsm/exporters/GLTFExporter.js')

/** 建场景 → 由 build() 填充 → 导出二进制 glb，返回字节数。 */
export async function exportGlb(file, build) {
  const THREE = await import('/home/zjarlin/projects/water-treatment/ui/node_modules/three/build/three.module.js')
  const scene = new THREE.Scene()
  build(scene, THREE)
  scene.updateMatrixWorld(true)
  const out = await new GLTFExporter().parseAsync(scene, { binary: true })
  const buf = Buffer.from(out)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, buf)
  return buf.length
}

/**
 * GLB 模型素材目录：把「磁盘上有哪些 .glb」和「清单里叫什么名字」拼成一张可查询的表。
 *
 * 为什么在这里做一次 glob 而不是抄一份文件名数组：素材由 `tools/blender` 程序化
 * 产出，增删一个模型只改 Blender 侧与 `specs/targets.json`；如果浏览器端再抄一份
 * 清单，两边迟早漂移，症状是「新模型做出来了但工坊里看不见」。
 *
 * 键名形如 `@scada-resource/glb/pump/three-lobe-centrifugal-pump.glb`；
 * 值是该资源的产物 URL（`?url` 由 Vite 接管：dev 走 `/@fs/…`，build 落到 `assets/*.glb`）。
 * 这条 glob 是静态的 —— 打包器据此知道要发射哪些文件，因此不支持运行期拼路径。
 *
 * 拼装逻辑在 `models.core.mjs`（纯函数、可在 `node --test` 下验证）；
 * 本文件只做两件 Node 里做不到的事：glob 与 `?raw`。
 */
import targetsRaw from '@scada-resource/specs/targets.json?raw'
import { buildModelCatalog as build, groupModels as group } from './models.core.mjs'

const assets = import.meta.glob('@scada-resource/glb/**/*.glb', {
  eager: true,
  query: '?url',
  import: 'default'
})

/**
 * 有些 GLB 在磁盘上存在但没进 `targets.json`（例如 Blender 调试产物）。
 * 它们仍然应该能在工坊里被看到，所以清单只用来「补名字」，不用来决定去留。
 */
function readTargets() {
  try {
    const parsed = JSON.parse(targetsRaw)
    const items = Array.isArray(parsed?.items) ? parsed.items : []
    return items.filter((item) => typeof item?.glb === 'string' && item.glb.endsWith('.glb'))
  } catch {
    // 清单读不出来不该让整个工坊空白：退化成「只有文件名」的目录。
    return []
  }
}

export function buildModelCatalog(input) {
  return build(input)
}

export function groupModels(models) {
  return group(models)
}

export const modelCatalog = build({ urls: assets, targets: readTargets() })

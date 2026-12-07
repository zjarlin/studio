<script setup lang="ts">
/**
 * 预览舞台：把 `Viewer` 契约套进 Vue 的生命周期。
 *
 * ## 为什么渲染器不是组件
 *
 * 十几种格式（PDF 分页 canvas、three.js 场景、DWG 的 SVG 平移缩放）都自带
 * DOM 生命周期与「渲染完成回调」。包成 Vue 组件会让每个查看器都要处理
 * `onMounted` + `watch` + `onUnmounted` 三件样板，而它们的实际形态都是
 * 「拿到字节就画一次」。所以这里只做一层薄壳：换文件 → 清理旧的 → 画新的。
 *
 * ## 竞态
 *
 * 用户连点两个文件时，前一个渲染器可能还在 `await`。用单调递增的 `ticket`
 * 作判据：只有最后一次请求的结果会被采纳，过期渲染器画出来的 DOM 立刻销毁，
 * 它的清理函数也马上调用（否则 PDF 的 document 与 three 的 WebGL 上下文会泄漏）。
 */
import { onBeforeUnmount, ref, watch } from 'vue'
import { Loading } from '@element-plus/icons-vue'
import { loadViewer } from '../../../viewers/registry.ts'
import { blobOf, extensionOf, type ViewerFile } from '../../../viewers/contract.ts'
import type { Renderer } from '@zjarlin/file-preview-ui/shared'

const props = defineProps<{
  /** 当前要显示的字节；`null` 表示空舞台。 */
  readonly file: { readonly name: string; readonly mime: string; readonly bytes: Uint8Array } | null
  /** 后端判的渲染器（`/detect`）；拿不到时用前端表兜底。 */
  readonly renderer: Renderer
}>()

const emit = defineEmits<{
  /** 一行「解析信息」（页数、实体数、工作表名…），不是错误。 */
  (event: 'report', message: string): void
  /** 致命错误：舞台画错误态，页面据此保留下载入口。 */
  (event: 'fail', message: string): void
}>()

const host = ref<HTMLDivElement | null>(null)
const loading = ref(false)
const failing = ref('')

let ticket = 0
let dispose: (() => void | Promise<void>) | undefined
const urls = new Set<string>()

function releaseUrls(): void {
  for (const url of urls) URL.revokeObjectURL(url)
  urls.clear()
}

async function release(): Promise<void> {
  const current = dispose
  dispose = undefined
  if (current !== undefined) {
    try {
      await current()
    } catch (error) {
      console.error('[file-preview] 渲染器清理失败', error)
    }
  }
  releaseUrls()
  host.value?.replaceChildren()
}

async function render(): Promise<void> {
  const mine = ++ticket
  await release()
  failing.value = ''
  emit('report', '')

  const file = props.file
  const element = host.value
  if (file === null || element === null) {
    loading.value = false
    return
  }

  loading.value = true
  const input: ViewerFile = {
    name: file.name,
    mime: file.mime,
    extension: extensionOf(file.name),
    // 拷贝一份：渲染器可以自由持有 / 转移（`slice()` 不共享底层 buffer）。
    bytes: file.bytes.slice(),
  }

  try {
    const viewer = await loadViewer(props.renderer)
    if (mine !== ticket) return
    const helpers = {
      objectUrl: () => {
        const url = URL.createObjectURL(blobOf(input.bytes, input.mime))
        urls.add(url)
        return url
      },
      revoke: (url: string) => {
        URL.revokeObjectURL(url)
        urls.delete(url)
      },
      report: (message: string) => {
        if (mine === ticket) emit('report', message)
      },
      fail: (message: string) => {
        if (mine === ticket) {
          failing.value = message
          emit('fail', message)
        }
      },
      exportFile: (name: string, data: string | Uint8Array, mime: string) => {
        const blob = typeof data === 'string' ? new Blob([data], { type: mime }) : blobOf(data, mime)
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = name
        anchor.click()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
      },
    }
    const cleanup = await viewer(element, input, helpers)
    if (mine !== ticket) {
      // 渲染期间换了文件：这一次的结果已经过期，立刻回收。
      if (typeof cleanup === 'function') await cleanup()
      return
    }
    dispose = cleanup === undefined ? undefined : () => cleanup()
  } catch (error) {
    if (mine !== ticket) return
    console.error('[file-preview] 预览失败', error)
    const message = `无法预览「${file.name}」：${error instanceof Error ? error.message : String(error)}`
    failing.value = message
    emit('fail', message)
    // 失败时给下载入口，而不是留一块空白。
    try {
      const fallback = await loadViewer('download')
      if (mine === ticket) {
        await fallback(element, input, {
          objectUrl: () => {
            const url = URL.createObjectURL(blobOf(input.bytes, input.mime))
            urls.add(url)
            return url
          },
          revoke: (url: string) => {
            URL.revokeObjectURL(url)
            urls.delete(url)
          },
          report: () => {},
          fail: () => {},
          exportFile: () => {},
        })
      }
    } catch (nested) {
      console.error('[file-preview] 兜底下载也失败', nested)
    }
  } finally {
    if (mine === ticket) loading.value = false
  }
}

/**
 * 四个**独立的** getter，不是 `() => [ … ]` 一个 getter。
 *
 * 父组件的模板写的是 `:file="{ name, mime, bytes }"`：每次父组件重渲染都会造一个
 * 新对象。用单个 getter 返回数组时，Vue 只对**整个返回值**做 `Object.is` 比较 ——
 * 数组每次都是新对象，于是每次重渲染都判成「换了文件」。而渲染器会通过 `report`
 * 回传一行信息 → 父组件 `note` 变化 → 重渲染 → 再触发 …… 无限循环。
 * 实测症状：文本的 `<pre>` 刚画上就被清空，截图里永远是「正在解析…」；
 * Markdown 因为不发 `report` 才侥幸稳住。
 *
 * 多源 `watch([getter, …])` 是逐项比较（每项 `Object.is`），所以只有这四件事真的变了
 * 才重画。`bytes` 是每份文件唯一的 `Uint8Array`（父组件从 `File.arrayBuffer()` 拷一份
 * 后不再替换），换文件才换引用，正好是这里要的语义。
 */
watch(
  [() => props.file?.bytes, () => props.file?.name, () => props.file?.mime, () => props.renderer],
  () => void render(),
  { immediate: true, flush: 'post' },
)

onBeforeUnmount(() => {
  ticket += 1
  void release()
})
</script>

<template>
  <div class="viewer-stage" :class="{ 'viewer-stage--loading': loading }">
    <div ref="host" class="viewer-stage__host" />
    <div v-if="loading" class="viewer-stage__overlay">
      <el-icon class="is-loading"><Loading /></el-icon>
      <span>正在解析…</span>
    </div>
    <div v-else-if="failing" class="viewer-stage__error">{{ failing }}</div>
  </div>
</template>

<style scoped>
.viewer-stage {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  background: var(--el-fill-color-blank);
}
/**
 * `height: 100%` 而不是只有 `min-height`。
 *
 * 「撑满可视区」有两种写法，只有一种对全部渲染器成立：
 * - `min-height:100%`：内容自然高度 ≥ 容器，文本 / Markdown 按内容滚动是对的，
 *   但 CAD 与 3D 的根节点写的是 `height:100%` —— 父级高度是 `auto`，百分比没有解，
 *   联合 `flex:1` 的 `min-height:0` 一起把画布压成 0 高（实测：DXF 解析成功、
 *   实体数正确，但 SVG 高度 0，屏幕上只有工具条）。
 * - `height:100%`：父容器高度由上面的 flex 布局确定，百分比有解。内容更高的
 *   （长文本、Markdown）由 `.viewer-stage` 的 `overflow:auto` 滚动，行为不变。
 *
 * 唯一代价是「内容比容器矮时也被拉到满高」—— 对预览来说这正是想要的居中效果。
 */
.viewer-stage__host { height: 100%; min-height: 100%; }
.viewer-stage__overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: color-mix(in srgb, var(--el-bg-color) 72%, transparent);
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.viewer-stage__error {
  position: absolute;
  right: 12px;
  bottom: 12px;
  left: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
  font-size: 12.5px;
}
</style>

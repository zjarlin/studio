<script setup lang="ts">
/**
 * 万能文件预览工作台。
 *
 * 旧插件 `aio-plugin-preview` 是一个独立页面（`main.js` + `history.js` + 12 个渲染器），
 * 这里把它变成 Studio 的一页：同样的渲染能力，但「最近打开」走本仓的
 * `/admin-api/file-preview/**`（按租户 + 用户隔离，30 天 / 100 条 / 256 MiB）。
 *
 * ## 三块区域
 *
 * - **文件栏**（左）：本次会话打开过的文件 + 最近打开的服务器历史。两者分开：
 *   前者是内存里的 `File`（含未下载的编辑草稿），后者是服务端副本。
 * - **舞台**（中）：`ViewerStage` 按渲染器懒加载。失败时页面仍保留下载入口。
 * - **信息条**（下）：名称、大小、渲染器、解析信息。
 *
 * ## 保存历史的判据
 *
 * 只保存 ≤ 4 MiB 的文件（与旧插件一致）：更大的文件在浏览器里仍可预览，
 * 但历史副本会让 30 天保留量爆掉。超限只提示一句，不影响预览。
 *
 * ## URL 状态
 *
 * 已提交的「正在看哪条历史」落 `?h=<id>`：刷新能回到同一个文件，复制链接也能。
 * 本次会话里打开的本地文件不落 URL —— 它的字节不在服务端，链接必然失效，
 * 落进去只会让「复制链接」变成一条骗人的地址。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  FilePreviewService,
  MAX_HISTORY_FILE_BYTES,
  PREVIEW_FORMATS,
  detectRenderer,
  formatTable,
  type PreviewHistoryEntry,
  type Renderer,
} from '@zjarlin/file-preview-ui/shared'
import { blobOf, formatBytes, extensionOf } from '../../viewers/contract.ts'
import { useMessage } from '@zjarlin/ui-ports/host'
import ViewerStage from './components/ViewerStage.vue'

defineOptions({ name: 'FilePreviewWorkspace' })

const service = useService(FilePreviewService)
const message = useMessage()
const route = useRoute()
const router = useRouter()

interface OpenedFile {
  readonly id: string
  readonly name: string
  readonly mime: string
  readonly bytes: Uint8Array
  readonly renderer: Renderer
  /** 打开时保存到历史的 id（超限 / 失败时为 `null`）。 */
  readonly historyId: string | null
}

const opened = ref<OpenedFile[]>([])
const currentId = ref<string | null>(null)
const filter = ref('')
const dragging = ref(false)
const loading = ref(false)
const note = ref('')
const error = ref('')
const savingNote = ref('')
const input = ref<HTMLInputElement | null>(null)

const history = ref<PreviewHistoryEntry[]>([])
const historyLoading = ref(false)
const historyError = ref('')

const table = formatTable(PREVIEW_FORMATS)

const current = computed(() => opened.value.find((file) => file.id === currentId.value) ?? null)
const currentRenderer = computed<Renderer>(() => current.value?.renderer ?? 'download')
const visibleOpened = computed(() => {
  const query = filter.value.trim().toLocaleLowerCase()
  if (query === '') return opened.value
  return opened.value.filter((file) => file.name.toLocaleLowerCase().includes(query))
})
const visibleHistory = computed(() => {
  const query = filter.value.trim().toLocaleLowerCase()
  if (query === '') return history.value
  return history.value.filter((entry) => entry.name.toLocaleLowerCase().includes(query))
})

/** 后端 `/detect` 与前端表必须同答案；这里用前端表即时出结果，调用后端只作校验。 */
function rendererOf(name: string): Renderer {
  return table.get(extensionOf(name)) ?? detectRenderer(name)
}

async function loadHistory(): Promise<void> {
  historyLoading.value = true
  historyError.value = ''
  try {
    history.value = [...(await service.history())]
  } catch (failure) {
    historyError.value = `读取历史失败：${failure instanceof Error ? failure.message : String(failure)}`
  } finally {
    historyLoading.value = false
  }
}

/** 保存到历史；失败只提示，不影响预览。 */
async function remember(file: OpenedFile): Promise<void> {
  if (file.bytes.byteLength > MAX_HISTORY_FILE_BYTES) {
    savingNote.value = '该文件超过 4 MiB，未写入历史；仍可正常预览'
    return
  }
  try {
    const saved = await service.save({
      name: file.name,
      mime: file.mime,
      content: base64Of(file.bytes),
    })
    savingNote.value = '已保存到 30 天浏览历史'
    await loadHistory()
    void saved
  } catch (failure) {
    savingNote.value = `历史保存失败：${failure instanceof Error ? failure.message : String(failure)}`
  }
}

function base64Of(bytes: Uint8Array): string {
  // 分块转：`String.fromCharCode(...bytes)` 对几 MB 的数组会爆调用栈。
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384))
  }
  return btoa(binary)
}

function bytesOf(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function select(id: string): void {
  currentId.value = id
  note.value = ''
  error.value = ''
  savingNote.value = ''
}

async function openLocal(files: FileList | readonly File[] | null | undefined): Promise<void> {
  const list = [...(files ?? [])]
  if (list.length === 0) return
  loading.value = true
  try {
    for (const file of list) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const entry: OpenedFile = {
        id: `${file.name}:${file.size}:${crypto.randomUUID()}`,
        name: file.name,
        mime: file.type,
        bytes,
        renderer: rendererOf(file.name),
        historyId: null,
      }
      opened.value = [entry, ...opened.value]
      currentId.value = entry.id
      note.value = ''
      error.value = ''
      savingNote.value = ''
      void remember(entry)
    }
  } finally {
    loading.value = false
    if (input.value !== null) input.value.value = ''
  }
}

/** 从服务端历史取回正文并作为「本次会话文件」打开。 */
async function openHistory(entry: PreviewHistoryEntry): Promise<void> {
  if (entry.size > MAX_HISTORY_FILE_BYTES) {
    message.warning(`「${entry.name}」超过 4 MiB 历史上限，无法重新打开`)
    return
  }
  loading.value = true
  try {
    const content = await service.open(entry.id)
    const opened_: OpenedFile = {
      id: `history:${entry.id}`,
      name: content.name,
      mime: content.mime,
      bytes: bytesOf(content.content),
      renderer: rendererOf(content.name),
      historyId: entry.id,
    }
    opened.value = [opened_, ...opened.value.filter((item) => item.id !== opened_.id)]
    currentId.value = opened_.id
    note.value = ''
    error.value = ''
    savingNote.value = ''
    void router.replace({ query: { ...route.query, h: entry.id } })
  } catch (failure) {
    error.value = `打开历史失败：${failure instanceof Error ? failure.message : String(failure)}`
  } finally {
    loading.value = false
  }
}

async function removeHistory(entry: PreviewHistoryEntry): Promise<void> {
  try {
    await message.confirm(`删除「${entry.name}」的历史副本？`, '删除历史')
  } catch {
    return
  }
  try {
    await service.remove(entry.id)
    history.value = history.value.filter((item) => item.id !== entry.id)
    if (route.query.h === entry.id) void router.replace({ query: { ...route.query, h: undefined } })
  } catch (failure) {
    historyError.value = `删除失败：${failure instanceof Error ? failure.message : String(failure)}`
  }
}

async function clearHistory(): Promise<void> {
  try {
    await message.confirm('清空当前用户全部预览历史？', '清空历史', { type: 'warning' })
  } catch {
    return
  }
  try {
    await service.clear()
    history.value = []
    if (route.query.h !== undefined) void router.replace({ query: { ...route.query, h: undefined } })
  } catch (failure) {
    historyError.value = `清空失败：${failure instanceof Error ? failure.message : String(failure)}`
  }
}

function download(): void {
  const file = current.value
  if (file === null) return
  const url = URL.createObjectURL(blobOf(file.bytes, file.mime))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function removeOpened(id: string): void {
  opened.value = opened.value.filter((file) => file.id !== id)
  if (currentId.value === id) currentId.value = opened.value[0]?.id ?? null
}

function drop(event: DragEvent): void {
  event.preventDefault()
  dragging.value = false
  void openLocal(event.dataTransfer?.files)
}

/** 拖到页面任何位置都算「丢进工作台」，避免用户必须精确落在左栏。 */
function onWindowDrop(event: DragEvent): void {
  if (event.dataTransfer === null) return
  event.preventDefault()
  void openLocal(event.dataTransfer.files)
}

watch(
  () => route.query.h,
  (value) => {
    if (typeof value !== 'string' || value === '') return
    const entry = history.value.find((item) => item.id === value)
    if (entry !== undefined && current.value?.historyId !== value) void openHistory(entry)
  },
)

onMounted(async () => {
  await loadHistory()
  const initial = route.query.h
  if (typeof initial === 'string' && initial !== '') {
    const entry = history.value.find((item) => item.id === initial)
    if (entry !== undefined) await openHistory(entry)
  }
  window.addEventListener('drop', onWindowDrop)
})
</script>

<template>
  <ContentWrap v-meta="{ parentName: '基础设施', name: '文件预览' }">
    <div class="preview" :class="{ 'preview--dragging': dragging }">
      <aside class="preview__side">
        <header class="preview__side-head">
          <strong>文件</strong>
          <el-button size="small" type="primary" :loading="loading" @click="input?.click()">选择…</el-button>
          <input ref="input" type="file" multiple hidden @change="openLocal(input?.files)" />
        </header>
        <el-input v-model="filter" size="small" clearable placeholder="筛选文件名" class="preview__filter" />

        <div
          class="preview__drop"
          @dragenter.prevent="dragging = true"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop="drop"
          @click="input?.click()"
        >
          把文件拖到这里，或点击选择
          <small>支持 {{ PREVIEW_FORMATS.length }} 类格式 · 单文件 256 MiB 内联</small>
        </div>

        <section class="preview__group">
          <h4>本次打开 <span v-if="opened.length">{{ opened.length }}</span></h4>
          <p v-if="visibleOpened.length === 0" class="preview__empty">还没有打开文件</p>
          <ul class="preview__list">
            <li
              v-for="file in visibleOpened"
              :key="file.id"
              :class="{ 'is-current': file.id === currentId }"
              @click="select(file.id)"
            >
              <span class="preview__name" :title="file.name">{{ file.name }}</span>
              <span class="preview__tag">{{ file.renderer }}</span>
              <button type="button" class="preview__close" title="关闭" @click.stop="removeOpened(file.id)">×</button>
            </li>
          </ul>
        </section>

        <section class="preview__group preview__group--history">
          <h4>
            最近打开
            <span v-if="history.length">{{ history.length }}</span>
            <el-button v-if="history.length" link size="small" type="danger" @click="clearHistory">清空</el-button>
          </h4>
          <p v-if="historyLoading" class="preview__empty">读取中…</p>
          <p v-else-if="historyError" class="preview__empty preview__empty--error">{{ historyError }}</p>
          <p v-else-if="visibleHistory.length === 0" class="preview__empty">暂无历史</p>
          <ul v-else class="preview__list">
            <li v-for="entry in visibleHistory" :key="entry.id" @click="openHistory(entry)">
              <span class="preview__name" :title="`${entry.name}\n${new Date(entry.openedAt).toLocaleString()}`">
                {{ entry.name }}
              </span>
              <span class="preview__size">{{ formatBytes(entry.size) }}</span>
              <button type="button" class="preview__close" title="删除历史副本" @click.stop="removeHistory(entry)">×</button>
            </li>
          </ul>
        </section>
      </aside>

      <main class="preview__main">
        <header class="preview__bar">
          <div class="preview__title">
            <b :title="current?.name">{{ current?.name ?? '未选择文件' }}</b>
            <span v-if="current">
              {{ formatBytes(current.bytes.byteLength) }} · {{ currentRenderer }}
              <template v-if="current.mime"> · {{ current.mime }}</template>
            </span>
          </div>
          <div class="preview__actions">
            <span v-if="note" class="preview__note">{{ note }}</span>
            <span v-if="savingNote" class="preview__note">{{ savingNote }}</span>
            <el-button size="small" :disabled="current === null" @click="download">下载</el-button>
          </div>
        </header>

        <el-alert v-if="error" class="preview__alert" type="error" :closable="false" show-icon :title="error" />

        <ViewerStage
          v-if="current"
          :file="{ name: current.name, mime: current.mime, bytes: current.bytes }"
          :renderer="currentRenderer"
          @report="note = $event"
          @fail="error = $event"
        />
        <div v-else class="preview__blank">
          <p>拖入或选择一个文件开始预览</p>
          <p class="preview__formats">
            <span v-for="format in PREVIEW_FORMATS" :key="format.renderer" class="preview__chip">
              {{ format.label }}
            </span>
          </p>
        </div>
      </main>
    </div>
  </ContentWrap>
</template>

<style scoped>
.preview { display: flex; gap: 14px; height: calc(100vh - 150px); min-height: 420px; }
.preview--dragging .preview__drop { border-color: var(--el-color-primary); background: var(--el-color-primary-light-9); }

.preview__side { display: flex; flex-direction: column; gap: 10px; width: 280px; flex: 0 0 auto; min-height: 0; }
.preview__side-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.preview__filter { flex: 0 0 auto; }
.preview__drop {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 12px;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  text-align: center;
  cursor: pointer;
}
.preview__drop small { font-size: 11px; opacity: .8; }

.preview__group { display: flex; flex-direction: column; min-height: 0; }
.preview__group--history { flex: 1 1 auto; overflow: auto; }
.preview__group h4 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}
.preview__group h4 span { font-weight: 400; opacity: .7; }
.preview__empty { margin: 2px 0; font-size: 12px; color: var(--el-text-color-placeholder); }
.preview__empty--error { color: var(--el-color-danger); }

.preview__list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; }
.preview__list li {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 6px;
  font-size: 12.5px;
  cursor: pointer;
}
.preview__list li:hover { background: var(--el-fill-color-light); }
.preview__list li.is-current { background: var(--el-color-primary-light-9); color: var(--el-color-primary); }
.preview__name { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.preview__tag, .preview__size { flex: 0 0 auto; font-size: 11px; color: var(--el-text-color-placeholder); }
.preview__close {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
  line-height: 1;
}
.preview__close:hover { background: var(--el-color-danger-light-9); color: var(--el-color-danger); }

.preview__main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
  background: var(--el-bg-color);
}
.preview__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.preview__title { display: flex; flex-direction: column; min-width: 0; }
.preview__title b { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.preview__title span { font-size: 11.5px; color: var(--el-text-color-secondary); }
.preview__actions { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.preview__note { font-size: 11.5px; color: var(--el-text-color-secondary); }
.preview__alert { margin: 8px 12px 0; }

.preview__blank {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--el-text-color-placeholder);
  font-size: 13px;
}
.preview__formats { display: flex; flex-wrap: wrap; gap: 6px; max-width: 420px; justify-content: center; }
.preview__chip {
  padding: 2px 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 999px;
  font-size: 11.5px;
}
</style>

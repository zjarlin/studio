<script setup lang="ts">
/**
 * 随心记工作台。
 *
 * 页签顺序沿用旧插件：随心记 / Wiki / 图谱 / 来源 / 凭据 / SSH / 待整理。
 * 已提交状态（页签、空间、搜索、状态、游标、详情）全部由 URL 承担，
 * 刷新、复制链接、前进后退恢复同一份视图；输入中的草稿留在对话框里，不进 URL。
 *
 * 数据入口只有 `MemoryService`（`@zjarlin/memory-ui/shared` 的抽象），
 * HTTP 实现在包的 `./di`，由宿主按依赖自动装配 —— 页面不碰传输层。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  MemoryService,
  NODE_KIND_LABELS,
  type MemoryGraph,
  type MemoryNode,
  type MemorySpace,
  type SecretSummary,
  type SourceList,
  type SourceView,
  type SshApplyResult,
  type SshHost,
} from '@zjarlin/memory-ui/shared'
import { useMessage } from '@zjarlin/ui-ports/host'
import { useVisibilityPolling } from '@zjarlin/ui-foundation/vue/visibility-polling'
import {
  DEFAULT_QUERY,
  MEMORY_TAB_LABELS,
  MEMORY_TABS,
  PAGE_SIZE,
  STATUS_FILTERS,
  effectiveStatus,
  isListTab,
  mergeQuery,
  parseQuery,
  serializeQuery,
  statusLabel,
  statusTagType,
  type MemoryQueryState,
  type MemoryTab,
} from './query'
import { formatTime, previewSourceText, sshStatusLabel } from './format'
import MemoryGraphView from './components/MemoryGraph.vue'
import MarkdownView from './components/MarkdownView.vue'
import NoteEditorDialog from './dialogs/NoteEditorDialog.vue'
import NoteDetailDialog from './dialogs/NoteDetailDialog.vue'
import ShareDialog from './dialogs/ShareDialog.vue'
import ImportDialog from './dialogs/ImportDialog.vue'
import NodeEditorDialog from './dialogs/NodeEditorDialog.vue'
import NodeDetailDialog from './dialogs/NodeDetailDialog.vue'
import SshEditorDialog from './dialogs/SshEditorDialog.vue'
import SshImportDialog from './dialogs/SshImportDialog.vue'
import ProposalDialog from './dialogs/ProposalDialog.vue'
import SecretValueDialog from './dialogs/SecretValueDialog.vue'

defineOptions({ name: 'MemoryWorkspace' })

const service = useService(MemoryService)
const message = useMessage()
const route = useRoute()
const router = useRouter()

// ── URL 驱动的已提交状态 ────────────────────────────────────────────────
const state = ref<MemoryQueryState>(parseQuery(route.query))
const spaces = ref<MemorySpace[]>([])
const spacesError = ref('')
/** URL 指向不可读空间时的提示；与传输错误分开，选回合法空间要能消失。 */
const spaceNotice = ref('')
const spacesLoading = ref(false)

const currentSpace = computed(() => {
  const selected = spaces.value.find((item) => item.id === state.value.space)
  return selected ?? spaces.value[0] ?? null
})
const canWrite = computed(() => currentSpace.value !== null && ['OWNER', 'EDITOR'].includes(currentSpace.value.role))

// ── 各页签数据 ──────────────────────────────────────────────────────────
const sources = ref<SourceList>({ sources: [], truncated: false, total: 0 })
const nodes = ref<MemoryNode[]>([])
const graph = ref<MemoryGraph>({ nodes: [], edges: [], total: 0, truncated: false })
const secrets = ref<SecretSummary[]>([])
const sshHosts = ref<SshHost[]>([])
const loading = ref(false)
const loadError = ref('')

const graphTitles = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {}
  for (const node of graph.value.nodes) map[node.id] = node.title
  for (const node of nodes.value) map[node.id] = node.title
  return map
})

/**
 * 状态下拉的取值。
 *
 * 「不过滤」必须换成一个非空标记（`all`）：Element Plus 把空串当成「没选」，
 * 直接绑 `''` 会让下拉显示占位符「请选择」，而数据其实是「全部状态」。
 */
const statusOptions = computed(() => STATUS_FILTERS.map((value) => ({
  value: value === '' ? 'all' : value,
  label: value === '' && state.value.tab === 'pending' ? '所有待整理' : statusLabel(value),
})))

function applyRoute(): void {
  state.value = parseQuery(route.query)
}

watch(() => route.query, () => {
  applyRoute()
  refreshSpaceNotice()
  // 同一文档内的 hash 导航不会重挂组件（页面 `keepAlive`），所以规范化必须跟着
  // 路由走，不能只在 `onMounted` 跑一次 —— 否则手改 URL、粘贴脏链接都会留着非法值。
  normalize()
}, { deep: true })

/** 一次导航只产生一条历史记录；默认值与空值省略，宿主其它 query 原样保留。 */
function navigate(next: Parameters<typeof mergeQuery>[1], replace = false): void {
  const query = mergeQuery(route.query, next)
  if (replace) void router.replace({ query })
  else void router.push({ query })
}

const OWNED_QUERY_KEYS = ['tab', 'space', 'q', 'status', 'offset', 'note', 'node'] as const

/**
 * 把地址栏里不合契约的值规范掉（幂等，用 replace 不制造历史节点）。
 *
 * 判据只看**当前 URL 与它的规范形**：「tab=乱写」「offset=-5」这类值必须回落默认，
 * 而默认值（`tab=notes`、`offset=0`）本身又该省略。不能拿内存里的 `state` 去比 ——
 * 页面开了 `keepAlive`，同一文档内的 hash 导航不会重新 `onMounted`，拿旧 state
 * 比较会把「把 URL 换成非法值再按回车」判成已经一致。
 *
 * 清理必须**逐个键显式传**（缺省写成 `undefined`）：`mergeQuery` 只删它收到的键，
 * 传 `{}` 等于什么都不改 —— 非法值会原地留着，而且看起来像「已经规范化过了」。
 */
function normalize(): void {
  const canonical: Record<string, string> = serializeQuery(parseQuery(route.query))
  const same = OWNED_QUERY_KEYS.every((key) => (route.query[key] ?? '') === (canonical[key] ?? ''))
  if (same) return
  const cleared: Partial<Record<(typeof OWNED_QUERY_KEYS)[number], string | undefined>> = {}
  for (const key of OWNED_QUERY_KEYS) cleared[key] = canonical[key]
  navigate(cleared, true)
}

// ── 加载 ────────────────────────────────────────────────────────────────
/**
 * 契约：`space` 缺省 = 第一个可读空间。URL 里显式写了不认识的空间时仍回落到
 * 第一个可读空间，但必须**说出来** —— 否则用户会以为链接里的空间被打开了。
 *
 * 这里不能用 `loadError`：`loadView()` 每轮都会清空它。也不能只在 `loadSpaces()`
 * 里算：同一文档内的 hash 导航（`keepAlive`）不会重挂组件，改 URL 里的 space
 * 也得重新判定。用户主动选回合法空间时提示同一个函数会把它清掉。
 */
function refreshSpaceNotice(): void {
  if (spaces.value.length === 0) return
  const selected = state.value.space
  spaceNotice.value = selected !== '' && !spaces.value.some((space) => space.id === selected)
    ? '此知识空间不存在或无权访问，已回落到第一个可读空间'
    : ''
}

async function loadSpaces(): Promise<void> {
  spacesLoading.value = true
  spacesError.value = ''
  spaceNotice.value = ''
  try {
    const result = await service.listSpaces()
    spaces.value = result
    if (result.length === 0) spacesError.value = '当前账号没有任何可读的知识空间'
    refreshSpaceNotice()
  } catch (failure) {
    spacesError.value = failure instanceof Error ? failure.message : '无法读取知识空间'
  } finally {
    spacesLoading.value = false
  }
}

async function loadSources(): Promise<void> {
  const spaceId = currentSpace.value?.id
  if (spaceId === undefined) return
  sources.value = await service.listSources({
    spaceId,
    query: state.value.q,
    status: effectiveStatus(state.value),
    distinct: state.value.tab === 'notes',
    offset: state.value.offset,
    limit: PAGE_SIZE,
  })
}

async function loadWiki(): Promise<void> {
  const spaceId = currentSpace.value?.id
  if (spaceId === undefined) return
  graph.value = await service.search({ query: state.value.q, limit: 200 }, spaceId)
  nodes.value = graph.value.nodes
}

async function loadGraph(): Promise<void> {
  const spaceId = currentSpace.value?.id
  if (spaceId === undefined) return
  graph.value = await service.graph(spaceId)
  nodes.value = graph.value.nodes
}

async function loadSecrets(): Promise<void> {
  secrets.value = await service.listSecrets(currentSpace.value?.id)
}

async function loadSsh(): Promise<void> {
  sshHosts.value = await service.listSshHosts()
}

async function loadView(polling = false): Promise<void> {
  loadError.value = ''
  if (currentSpace.value === null && state.value.tab !== 'ssh') return
  if (!polling) loading.value = true
  try {
    switch (state.value.tab) {
      case 'notes':
      case 'sources':
      case 'pending':
        await loadSources()
        break
      case 'wiki':
        await loadWiki()
        break
      case 'graph':
        await loadGraph()
        break
      case 'credentials':
        await loadSecrets()
        break
      case 'ssh':
        await loadSsh()
        break
    }
  } catch (failure) {
    const text = failure instanceof Error ? failure.message : '加载失败'
    if (polling) message.error(text)
    else loadError.value = text
  } finally {
    if (!polling) loading.value = false
  }
}

// ── 对话框 ──────────────────────────────────────────────────────────────
const noteEditorOpen = ref(false)
const noteEditorMode = ref<'create' | 'edit'>('create')
const noteEditorId = ref('')
const noteDetailOpen = ref(false)
const noteDetailId = ref('')
const shareOpen = ref(false)
const shareSourceId = ref('')
const importOpen = ref(false)
const nodeEditorOpen = ref(false)
const nodeEditorMode = ref<'create' | 'edit'>('create')
const nodeEditorId = ref('')
const nodeDetailOpen = ref(false)
const nodeDetailId = ref('')
const sshEditorOpen = ref(false)
const sshHostId = ref('')
const sshImportOpen = ref(false)
const proposalOpen = ref(false)
const proposalSourceId = ref('')
const secretOpen = ref(false)
const secretKind = ref<'secret' | 'plain'>('secret')
const secretId = ref('')
const secretValue = ref('')
const secretTitle = ref('凭据')

const anyDialogOpen = computed(() => [
  noteEditorOpen, noteDetailOpen, shareOpen, importOpen, nodeEditorOpen, nodeDetailOpen,
  sshEditorOpen, sshImportOpen, proposalOpen, secretOpen,
].some((flag) => flag.value))

/** 详情写进 URL：刷新/复制链接能恢复的是「同一条记录」，不是列表里第几条。 */
watch(() => state.value.note, (id) => {
  noteDetailId.value = id
  noteDetailOpen.value = id !== ''
}, { immediate: true })
watch(() => state.value.node, (id) => {
  nodeDetailId.value = id
  nodeDetailOpen.value = id !== ''
}, { immediate: true })

function openNoteDetail(id: string): void {
  navigate({ note: id, node: undefined })
}

function closeNoteDetail(): void {
  noteDetailOpen.value = false
  if (state.value.note !== '') navigate({ note: undefined })
}

function openNodeDetail(id: string): void {
  navigate({ node: id, note: undefined })
}

function closeNodeDetail(): void {
  nodeDetailOpen.value = false
  if (state.value.node !== '') navigate({ node: undefined })
}

function editNoteFromDetail(id: string): void {
  closeNoteDetail()
  noteEditorMode.value = 'edit'
  noteEditorId.value = id
  noteEditorOpen.value = true
}

function shareFromDetail(id: string): void {
  closeNoteDetail()
  shareSourceId.value = id
  shareOpen.value = true
}

function editNodeFromDetail(id: string): void {
  closeNodeDetail()
  nodeEditorMode.value = 'edit'
  nodeEditorId.value = id
  nodeEditorOpen.value = true
}

async function refresh(): Promise<void> {
  await loadView()
}

// ── 列表动作 ────────────────────────────────────────────────────────────
async function run(action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch (failure) {
    message.error(failure instanceof Error ? failure.message : '操作失败')
  }
}

async function retrySource(id: string): Promise<void> {
  await run(async () => {
    await service.retrySource(id)
    message.success('已重新排队整理')
    await refresh()
  })
}

async function deleteSource(source: SourceView): Promise<void> {
  try {
    await message.confirm('删除后该记录及其关联资料将无法恢复。', '删除记录', { type: 'warning' })
  } catch {
    return
  }
  await run(async () => {
    await service.deleteSource(source.id)
    message.success('已删除')
    await refresh()
  })
}

function openProposal(id: string): void {
  proposalSourceId.value = id
  proposalOpen.value = true
}

function openSecret(secret: SecretSummary): void {
  secretKind.value = 'secret'
  secretId.value = secret.id
  secretTitle.value = secret.label || '凭据'
  secretOpen.value = true
}

async function applySsh(host: SshHost): Promise<void> {
  try {
    await message.confirm('确认把此配置写入所选配对设备？', '写入 SSH 配置', { type: 'warning' })
  } catch {
    return
  }
  await run(async () => {
    const result: SshApplyResult = await service.applySshHost(host.id)
    message.warning(result.message)
    await refresh()
  })
}

async function verifySsh(host: SshHost): Promise<void> {
  await run(async () => {
    const result = await service.verifySshHost(host.id)
    message.warning(result.message)
    if (result.publicKey) {
      secretKind.value = 'plain'
      secretId.value = ''
      secretValue.value = result.publicKey
      secretTitle.value = '本机 SSH 公钥'
      secretOpen.value = true
    }
    await refresh()
  })
}

async function deleteSsh(host: SshHost): Promise<void> {
  try {
    await message.confirm('删除主机及配对设备中的对应配置？', '删除 SSH 主机', { type: 'warning' })
  } catch {
    return
  }
  await run(async () => {
    await service.deleteSshHost(host.id)
    message.success('SSH 主机已删除')
    await refresh()
  })
}

// ── 页签 / 筛选 ─────────────────────────────────────────────────────────
function switchTab(tab: MemoryTab): void {
  if (tab === state.value.tab) return
  navigate({ tab: tab === 'notes' ? undefined : tab, note: undefined, node: undefined, offset: undefined, status: undefined, q: undefined })
}

const searchDraft = ref(state.value.q)
watch(() => state.value.q, (value) => { searchDraft.value = value })

function submitSearch(): void {
  navigate({ q: searchDraft.value.trim() || undefined, offset: undefined, note: undefined, node: undefined })
}

function changeSpace(spaceId: string): void {
  navigate({ space: spaceId || undefined, offset: undefined, note: undefined, node: undefined })
}

function changeStatus(status: string): void {
  navigate({ status: status === 'all' || status === '' ? undefined : status, offset: undefined, note: undefined, node: undefined })
}

const pageNo = computed(() => Math.floor(state.value.offset / PAGE_SIZE) + 1)
const hasNext = computed(() => state.value.tab === 'wiki' ? false : sources.value.truncated)
const totalOf = computed(() => state.value.tab === 'wiki' ? nodes.value.length : sources.value.total)

function previousPage(): void {
  const offset = Math.max(0, state.value.offset - PAGE_SIZE)
  navigate({ offset: offset > 0 ? String(offset) : undefined, note: undefined, node: undefined })
}

function nextPage(): void {
  if (!hasNext.value) return
  navigate({ offset: String(state.value.offset + PAGE_SIZE), note: undefined, node: undefined })
}

// ── 轮询：列表页无弹窗时 3s 一轮 ────────────────────────────────────────
useVisibilityPolling({
  intervalMs: 3000,
  immediate: false,
  enabled: () => !anyDialogOpen.value && isListTab(state.value.tab),
  callback: () => loadView(true),
})

// ── 生命周期 ────────────────────────────────────────────────────────────
watch(
  () => [state.value.tab, state.value.space, state.value.q, state.value.status, state.value.offset] as const,
  () => { void loadView() },
)
watch(spaces, () => { void loadView() })

onMounted(async () => {
  normalize()
  await loadSpaces()
  await loadView()
})

const emptyHint = computed(() => state.value.tab === 'pending' ? '暂无待整理记录' : '暂无记录')
</script>

<template>
  <ContentWrap v-meta="{ parentName: '知识工具', name: '随心记' }">
    <div class="flex flex-col gap-3">
      <el-alert v-if="spacesError" :title="spacesError" type="error" :closable="false" />
      <el-alert v-if="spaceNotice" :title="spaceNotice" type="warning" :closable="false" />
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-13px text-[var(--el-text-color-secondary)]">知识空间</span>
        <el-select
          :model-value="currentSpace?.id ?? ''"
          class="!w-220px"
          :loading="spacesLoading"
          placeholder="选择空间"
          @update:model-value="changeSpace"
        >
          <el-option v-for="space in spaces" :key="space.id" :label="`${space.title}（${space.role}）`" :value="space.id" />
        </el-select>
        <el-button @click="refresh">
          <Icon class="mr-5px" icon="ep:refresh" />刷新
        </el-button>
        <el-button type="primary" :disabled="!canWrite" @click="noteEditorMode = 'create'; noteEditorId = ''; noteEditorOpen = true">
          写随心记
        </el-button>
        <el-button :disabled="!canWrite" @click="nodeEditorMode = 'create'; nodeEditorId = ''; nodeEditorOpen = true">
          新建条目
        </el-button>
        <el-button :disabled="!canWrite" @click="importOpen = true">导入资料</el-button>
        <span v-if="currentSpace" class="ml-auto text-12px text-[var(--el-text-color-secondary)]">
          {{ currentSpace.title }} · {{ currentSpace.role === 'OWNER' ? '可写' : currentSpace.role === 'EDITOR' ? '可写' : '只读' }}
        </span>
      </div>

      <el-tabs :model-value="state.tab" class="memory-tabs" @update:model-value="switchTab($event as MemoryTab)">
        <el-tab-pane v-for="tab in MEMORY_TABS" :key="tab" :label="MEMORY_TAB_LABELS[tab]" :name="tab" />
      </el-tabs>

      <div v-if="isListTab(state.tab) || state.tab === 'wiki'" class="flex flex-wrap items-center gap-2">
        <el-input
          v-model="searchDraft"
          class="!w-280px"
          maxlength="256"
          clearable
          placeholder="搜索记录"
          @keyup.enter="submitSearch"
          @clear="submitSearch"
        />
        <el-button @click="submitSearch">搜索</el-button>
        <el-select
          v-if="isListTab(state.tab)"
          :model-value="state.status === '' ? 'all' : state.status"
          class="!w-160px"
          @update:model-value="changeStatus"
        >
          <el-option v-for="option in statusOptions" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </div>

      <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" />

      <div v-loading="loading" class="flex min-h-120px flex-col gap-3">
        <!-- 随心记 / 来源 / 待整理：同一份来源列表，去重与状态筛选不同 -->
        <template v-if="isListTab(state.tab)">
          <div class="flex items-center justify-between text-13px text-[var(--el-text-color-secondary)]">
            <span>{{ totalOf }} 条记录 · 第 {{ pageNo }} 页</span>
            <div class="flex gap-1">
              <el-button size="small" :disabled="state.offset === 0" @click="previousPage">上一页</el-button>
              <el-button size="small" :disabled="!hasNext" @click="nextPage">下一页</el-button>
            </div>
          </div>
          <el-empty v-if="sources.sources.length === 0 && !loading" :description="emptyHint" />
          <article
            v-for="source in sources.sources"
            :key="source.id"
            class="flex flex-col gap-2 rounded-lg border border-[var(--el-border-color)] p-4"
          >
            <div class="flex flex-wrap items-center gap-2">
              <strong class="text-14px">{{ source.title || '（无标题）' }}</strong>
              <el-tag size="small" :type="statusTagType(source.status)">{{ statusLabel(source.status) }}</el-tag>
              <span class="text-12px text-[var(--el-text-color-secondary)]">{{ formatTime(source.updatedAt) }}</span>
              <span v-if="source.attachments.length" class="text-12px text-[var(--el-text-color-secondary)]">
                {{ source.attachments.length }} 张图片
              </span>
            </div>
            <div class="text-13px">
              <MarkdownView :source="previewSourceText(source.text)" />
            </div>
            <el-alert v-if="source.error" :title="source.error" type="warning" :closable="false" />
            <div class="flex flex-wrap gap-1">
              <el-button size="small" @click="openNoteDetail(source.id)">查看详情</el-button>
              <el-button v-if="source.canEdit" size="small" @click="noteEditorMode = 'edit'; noteEditorId = source.id; noteEditorOpen = true">
                编辑记录
              </el-button>
              <el-button v-if="source.canEdit" size="small" @click="shareSourceId = source.id; shareOpen = true">分享</el-button>
              <el-button v-if="source.canDelete" size="small" type="danger" plain @click="deleteSource(source)">删除记录</el-button>
              <el-button
                v-if="source.canEdit && ['pending', 'failed', 'conflict'].includes(source.status)"
                size="small"
                @click="retrySource(source.id)"
              >
                重试整理
              </el-button>
              <el-button v-if="source.status === 'conflict'" size="small" type="warning" plain @click="openProposal(source.id)">
                查看提案
              </el-button>
            </div>
          </article>
        </template>

        <!-- Wiki：已整理条目检索 -->
        <template v-else-if="state.tab === 'wiki'">
          <el-empty v-if="nodes.length === 0 && !loading" description="暂无知识条目" />
          <article
            v-for="node in nodes"
            :key="node.id"
            class="flex flex-col gap-2 rounded-lg border border-[var(--el-border-color)] p-4"
          >
            <div class="flex flex-wrap items-center gap-2">
              <strong class="text-14px">{{ node.title }}</strong>
              <el-tag size="small">{{ NODE_KIND_LABELS[node.kind] }}</el-tag>
              <span v-for="tag in node.tags" :key="tag" class="text-12px text-[var(--el-text-color-secondary)]">#{{ tag }}</span>
            </div>
            <p class="text-13px text-[var(--el-text-color-regular)]">{{ previewSourceText(node.content, 240) }}</p>
            <div class="flex gap-1">
              <el-button size="small" @click="openNodeDetail(node.id)">查看条目</el-button>
              <el-button v-if="canWrite" size="small" @click="nodeEditorMode = 'edit'; nodeEditorId = node.id; nodeEditorOpen = true">
                编辑条目
              </el-button>
            </div>
          </article>
        </template>

        <!-- 图谱 -->
        <MemoryGraphView
          v-else-if="state.tab === 'graph'"
          :nodes="graph.nodes"
          :edges="graph.edges"
          :truncated="graph.truncated"
          @select="openNodeDetail"
        />

        <!-- 凭据 -->
        <template v-else-if="state.tab === 'credentials'">
          <el-empty v-if="secrets.length === 0 && !loading" description="暂无凭据" />
          <article
            v-for="secret in secrets"
            :key="secret.id"
            class="flex items-center justify-between gap-2 rounded-lg border border-[var(--el-border-color)] p-4"
          >
            <div class="flex flex-col gap-1">
              <strong class="text-14px">{{ secret.label || '（未命名凭据）' }}</strong>
              <span class="text-12px tracking-widest text-[var(--el-text-color-secondary)]">••••••••</span>
            </div>
            <el-button size="small" :disabled="!secret.canReveal" @click="openSecret(secret)">查看凭据</el-button>
          </article>
        </template>

        <!-- SSH 主机元数据 -->
        <template v-else-if="state.tab === 'ssh'">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="mr-auto text-15px font-semibold">SSH 连接</h2>
            <el-button size="small" @click="sshHostId = ''; sshEditorOpen = true">添加主机</el-button>
            <el-button size="small" @click="sshImportOpen = true">从设备导入</el-button>
          </div>
          <el-empty v-if="sshHosts.length === 0 && !loading" description="暂无 SSH 主机" />
          <article
            v-for="host in sshHosts"
            :key="host.id"
            class="flex flex-col gap-2 rounded-lg border border-[var(--el-border-color)] p-4"
          >
            <div class="flex flex-wrap items-center gap-2">
              <strong class="text-14px">ssh {{ host.alias }}</strong>
              <el-tag size="small">{{ sshStatusLabel(host.status) }}</el-tag>
              <span class="text-12px text-[var(--el-text-color-secondary)]">{{ host.deviceLabel || '未绑定设备标签' }}</span>
            </div>
            <div class="text-13px">{{ host.user }}@{{ host.hostname }}:{{ host.port }}</div>
            <el-alert v-if="host.lastError" :title="host.lastError" type="warning" :closable="false" />
            <div class="flex flex-wrap gap-1">
              <el-button size="small" @click="sshHostId = host.id; sshEditorOpen = true">编辑 SSH 主机</el-button>
              <el-button size="small" @click="applySsh(host)">重写配置</el-button>
              <el-button size="small" @click="verifySsh(host)">验证免密</el-button>
              <el-button size="small" type="danger" plain @click="deleteSsh(host)">删除 SSH 主机</el-button>
            </div>
          </article>
        </template>
      </div>
    </div>
  </ContentWrap>

  <NoteEditorDialog
    v-model="noteEditorOpen"
    :mode="noteEditorMode"
    :space-id="currentSpace?.id ?? ''"
    :source-id="noteEditorId"
    :can-write="canWrite"
    @saved="refresh"
  />
  <NoteDetailDialog
    v-model="noteDetailOpen"
    :source-id="noteDetailId"
    @update:model-value="!$event && closeNoteDetail()"
    @edit="editNoteFromDetail"
    @share="shareFromDetail"
  />
  <ShareDialog v-model="shareOpen" :source-id="shareSourceId" :can-edit="canWrite" />
  <ImportDialog v-model="importOpen" :space-id="currentSpace?.id ?? ''" :can-write="canWrite" @saved="refresh" />
  <NodeEditorDialog
    v-model="nodeEditorOpen"
    :mode="nodeEditorMode"
    :space-id="currentSpace?.id ?? ''"
    :node-id="nodeEditorId"
    :can-write="canWrite"
    @saved="refresh"
  />
  <NodeDetailDialog
    v-model="nodeDetailOpen"
    :node-id="nodeDetailId"
    :can-write="canWrite"
    :titles="graphTitles"
    @update:model-value="!$event && closeNodeDetail()"
    @edit="editNodeFromDetail"
    @deleted="refresh"
  />
  <SshEditorDialog v-model="sshEditorOpen" :host-id="sshHostId" @saved="refresh" />
  <SshImportDialog v-model="sshImportOpen" @saved="refresh" />
  <ProposalDialog v-model="proposalOpen" :source-id="proposalSourceId" :can-write="canWrite" @resolved="refresh" />
  <SecretValueDialog
    v-model="secretOpen"
    :title="secretTitle"
    :kind="secretKind"
    :secret-id="secretId"
    :value="secretValue"
  />
</template>

<style scoped>
/* 页签头必须在内容上方；Element Plus 默认就是 top，这里只固定滚动行为，
   不覆盖内部结构。 */
.memory-tabs :deep(.el-tabs__header) {
  margin-bottom: 12px;
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, Upload, Search, Grid, List, Connection, Lock, Delete, CircleCheck, ArrowDown, Setting } from '@element-plus/icons-vue'
import type { Item } from '../../kernel/loader'
import { service } from '../../kernel/registry'
import type { MarketService, PluginVersion } from './index'
import { iconFor } from '../layout/menuIcons'
import MarketGraph from './MarketGraph.vue'
const props = withDefaults(defineProps<{ embedded?: boolean }>(), { embedded: false })
const { data, busy, refresh, versions, activateVersion, setAutoUpdate, setRetain, loader } = service<MarketService>('std:market')
const route = useRoute()
const router = useRouter()
const localTerm = ref('')
const localStatus = ref('all')
const localView = ref<'grid' | 'list' | 'graph'>('grid')
const errors = loader.errors
const items = computed(() => data.value?.plugins || [])
// 版本变化（上传、切换、清理）后丢掉卡片下拉缓存，避免展示已删除的版本。
watch(
  () => items.value.map((item) => `${item.id}@${item.version}`).join(','),
  () => { cardVersions.value = {} },
)
const term = computed(() => props.embedded ? localTerm.value : String(route.query.q || '').slice(0, 120))
const filterKey = computed(() => props.embedded ? localStatus.value : String(route.query.status || 'all'))
const viewMode = computed<'grid' | 'list' | 'graph'>(() => {
  const raw = props.embedded ? localView.value : String(route.query.view || '')
  return raw === 'list' ? 'list' : raw === 'graph' ? 'graph' : 'grid'
})
const list = computed(() => viewMode.value === 'list')
const graph = computed(() => viewMode.value === 'graph')
const filters = [
  { key: 'all', title: '全部插件', match: () => true },
  { key: 'installed', title: '已安装', match: (p: Item) => p.installed },
  { key: 'available', title: '未安装', match: (p: Item) => !p.installed },
  { key: 'disabled', title: '已停用', match: (p: Item) => p.installed && !p.enabled },
]
const filter = computed(() => filters.find((f) => f.key === filterKey.value) || filters[0])
const matches = computed(() => {
  const tokens = term.value.toLowerCase().trim().split(/\s+/)
  return items.value.filter((p) =>
    tokens.every((t) => `${p.name} ${p.id} ${p.description}`.toLowerCase().includes(t)),
  )
})
const results = computed(() => matches.value.filter(filter.value.match))
const file = ref<HTMLInputElement>()
const focused = ref('')
const detail = computed(() => items.value.find((p) => p.id === focused.value))
const history = ref<PluginVersion[]>([])
/** 卡片版下拉：按插件缓存版本列表，展开时才请求。 */
const cardVersions = ref<Record<string, PluginVersion[]>>({})
const cardBusy = ref('')
const retainOpen = ref(false)
const retainDraft = ref(3)
const retainSaving = ref(false)
const retainLimit = computed(() => data.value?.retain ?? 3)
const historyBusy = ref(false)
const historyError = ref('')
let historyRequest = 0
async function loadHistory(id: string) {
  const request = ++historyRequest
  historyBusy.value = true
  historyError.value = ''
  try {
    const result = await versions(id)
    if (request === historyRequest) history.value = result
  } catch (error) {
    if (request === historyRequest) historyError.value = String(error)
  } finally {
    if (request === historyRequest) historyBusy.value = false
  }
}
watch(focused, (id) => {
  history.value = []
  historyError.value = ''
  historyRequest += 1
  if (id) void loadHistory(id)
})
const dependents = (item: Item) => items.value.filter((p) => p.enabled && p.requires.includes(item.id))
const groups = computed(() => {
  const item = detail.value
  if (!item) {
    return []
  }
  return [
    { title: '正在使用此插件', ids: dependents(item).map((user) => user.id) },
    { title: '必需依赖', ids: item.requires },
    { title: '可选依赖', ids: item.optional },
  ].filter((g) => g.ids.length)
})
const errorOf = (item: Item) => loader.errors.value.get(item.id) || item.error
const status = (item: Item) =>
  errorOf(item)
    ? '异常'
    : item.active
      ? '运行中'
      : item.enabled
        ? '待激活'
        : item.installed
          ? '已停用'
          : '未安装'
let editing = false
function change(key: string, value: string) {
  const next = String(value ?? '')
  if (props.embedded) {
    if (key === 'q') localTerm.value = next.slice(0, 120)
    else if (key === 'status') localStatus.value = next || 'all'
    else if (key === 'view') localView.value = next === 'list' ? 'list' : next === 'graph' ? 'graph' : 'grid'
    return
  }
  const query = { ...route.query, [key]: next || undefined }
  const replace = key === 'q' && editing
  editing = key === 'q'
  void router[replace ? 'replace' : 'push']({ query })
}
async function confirm(text: string, title: string) {
  return ElMessageBox.confirm(text, title, {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'warning',
  }).then(
    () => true,
    () => false,
  )
}
async function action(item: Item, op: string) {
  if (op !== 'install' && dependents(item).length) {
    focused.value = item.id
    return
  }
  if (op === 'disable' && !(await confirm(`确认停用「${item.name}」？`, '停用插件'))) {
    return
  }
  if (
    op === 'uninstall' &&
    !(await confirm(`确认卸载「${item.name}」？本地制品和业务数据将保留。`, '卸载插件'))
  ) {
    return
  }
  await refresh(`market/${item.id}/${op}`)
}
async function switchVersion(item: Item, version: PluginVersion) {
  if (version.active || busy.value) return
  if (!(await confirm(`确认将「${item.name}」切换到 v${version.version}？`, '切换插件版本'))) return
  await activateVersion(item.id, version.version, version.sha256)
  delete cardVersions.value[item.id]
  if (focused.value === item.id) await loadHistory(item.id)
}
async function loadCardVersions(item: Item) {
  if (cardVersions.value[item.id] || cardBusy.value === item.id) return
  cardBusy.value = item.id
  try {
    cardVersions.value = { ...cardVersions.value, [item.id]: await versions(item.id) }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    if (cardBusy.value === item.id) cardBusy.value = ''
  }
}
function openRetain() {
  retainDraft.value = retainLimit.value
  retainOpen.value = true
}
async function saveRetain() {
  if (retainSaving.value) return
  retainSaving.value = true
  try {
    await setRetain(retainDraft.value)
    retainOpen.value = false
    cardVersions.value = {}
    if (focused.value) await loadHistory(focused.value)
  } finally {
    retainSaving.value = false
  }
}
async function onAutoUpdate(item: Item, value: boolean | string | number) {
  const enabled = value === true
  if (!item.installed || busy.value || enabled === item.autoUpdate) return
  const text = enabled
    ? `打开后，「${item.name}」会切到已入库的最新版本，之后上传也会自动更新。`
    : `关闭后，「${item.name}」固定在 v${item.version}，新上传的制品不会自动替换。`
  if (!(await confirm(text, enabled ? '打开自动更新' : '关闭自动更新'))) return
  await setAutoUpdate(item.id, enabled)
  if (focused.value === item.id) await loadHistory(item.id)
}
async function upload() {
  const archive = file.value?.files?.[0]
  if (!archive || !file.value) {
    return
  }
  file.value.value = ''
  if (await confirm(`仅限可信插件。上传 ${archive.name} 并更新已安装版本？`, '上传制品')) {
    await refresh('upload', archive)
  }
}
</script>
<template>
  <div class="market-panel" :class="{ embedded: props.embedded }">
  <div class="flex items-center flex-wrap gap-3 mb-4">
    <h1 v-if="!props.embedded" class="m-0 text-xl">插件市场</h1>
    <small v-if="data" class="flex items-center gap-1 text-[var(--el-text-color-secondary)]">
      <ElIcon color="var(--el-color-success)"><CircleCheck /></ElIcon>
      {{
        data.safe
          ? '安全模式'
          : data.checkedAt
            ? '上次同步 ' + new Date(data.checkedAt).toLocaleTimeString('zh-CN')
            : data.online
              ? '正在同步'
              : '本地市场'
      }}
    </small>
    <div class="ml-auto flex">
      <ElButton :icon="Setting" :disabled="busy" @click="openRetain">版本保留</ElButton>
      <ElButton :icon="Refresh" :disabled="busy || data?.safe" @click="refresh('check')"
        >检查更新</ElButton
      >
      <ElButton type="primary" :icon="Upload" :disabled="busy || data?.safe" @click="file?.click()"
        >上传制品</ElButton
      >
      <input ref="file" hidden type="file" accept=".stdplug" @change="upload" />
    </div>
  </div>
  <ElAlert v-if="data?.error" :title="data.error" type="warning" :closable="false" />
  <div class="market-bar flex items-center flex-wrap gap-3 mb-4">
    <ElTabs
      :model-value="filter.key"
      @tab-change="(key: string | number) => change('status', key === 'all' ? '' : String(key))"
    >
      <ElTabPane v-for="opt in filters" :key="opt.key" :name="opt.key">
        <template #label
          >{{ opt.title }} <span class="count">{{ matches.filter(opt.match).length }}</span></template
        >
      </ElTabPane>
    </ElTabs>
    <ElInput
      id="search"
      :model-value="term"
      maxlength="120"
      placeholder="搜索插件名称、标识或描述"
      clearable
      :prefix-icon="Search"
      @update:model-value="change('q', $event)"
      @blur="editing = false"
    />
    <ElButtonGroup>
      <ElButton
        id="grid"
        :icon="Grid"
        aria-label="网格视图"
        title="网格视图"
        :type="!list && !graph ? 'primary' : ''"
        @click="change('view', '')"
      />
      <ElButton
        id="list"
        :icon="List"
        aria-label="列表视图"
        title="列表视图"
        :type="list ? 'primary' : ''"
        @click="change('view', 'list')"
      />
      <ElButton
        id="graph"
        :icon="Connection"
        aria-label="知识图谱"
        title="知识图谱"
        :type="graph ? 'primary' : ''"
        @click="change('view', 'graph')"
      />
    </ElButtonGroup>
  </div>
  <ElSkeleton v-if="!data" animated />
  <ElEmpty v-else-if="!results.length" :description="term ? '没有匹配的插件' : '暂无插件'" />
  <MarketGraph
    v-else-if="graph"
    :items="results"
    :all-items="items"
    :busy="busy"
    :safe="data?.safe ?? false"
    :errors="errors"
    @action="action"
    @auto-update="onAutoUpdate"
  />
  <div v-else id="rows" :class="{ list }">
    <article v-for="item in results" :key="item.id" class="plugin">
      <ElIcon :data-icon="item.icon" class="badge"><component :is="iconFor(item.icon || 'page')" /></ElIcon>
      <div class="title flex items-center flex-wrap gap-2">
        <button class="font-bold text-base hover:text-blue-500" @click="focused = item.id">
          {{ item.name }}
        </button>
        <ElDropdown
          v-if="item.installed"
          trigger="click"
          placement="bottom-start"
          @visible-change="(visible: boolean) => visible && loadCardVersions(item)"
        >
          <ElTag size="small" type="info" effect="light" class="version-tag" :title="'切换 ' + item.name + ' 的版本'">
            v{{ item.version }}
            <ElIcon class="version-arrow"><ArrowDown /></ElIcon>
          </ElTag>
          <template #dropdown>
            <ElDropdownMenu class="version-menu">
              <ElDropdownItem
                v-for="version in cardVersions[item.id] || []"
                :key="version.sha256"
                :disabled="version.active || busy"
                @click="switchVersion(item, version)"
              >
                <span>v{{ version.version }}</span>
                <small v-if="version.active" class="ml-2 text-[var(--el-text-color-secondary)]">当前运行</small>
              </ElDropdownItem>
              <ElDropdownItem v-if="!cardVersions[item.id]" disabled>
                {{ cardBusy === item.id ? '加载中…' : '暂无版本' }}
              </ElDropdownItem>
            </ElDropdownMenu>
          </template>
        </ElDropdown>
        <ElTag v-else size="small" type="info" effect="light" disable-transitions>v{{ item.version }}</ElTag>
        <label
          v-if="item.installed"
          class="ml-auto inline-flex items-center gap-1.5 text-xs text-[var(--el-text-color-secondary)]"
          :title="item.autoUpdate ? '上传新版本后自动切换' : '已固定当前版本'"
        >
          <span>自动更新</span>
          <ElSwitch
            size="small"
            :model-value="item.autoUpdate"
            :disabled="busy || data?.safe"
            :aria-label="'自动更新 ' + item.name"
            @change="(value: boolean | string | number) => onAutoUpdate(item, value)"
          />
        </label>
      </div>
      <p :class="{ problem: errorOf(item) }">{{ errorOf(item) || item.description || item.id }}</p>
      <span class="state" :class="{ running: item.active, problem: errorOf(item) }">{{ status(item) }}</span>
      <div class="controls flex items-center">
        <ElButton
          size="small"
          :type="item.enabled ? '' : 'primary'"
          :icon="item.enabled && dependents(item).length ? Lock : undefined"
          :disabled="busy || (data?.safe && !item.enabled)"
          @click="action(item, item.enabled ? 'disable' : 'install')"
          >{{ item.enabled ? '停用' : item.installed ? '启用' : '安装' }}</ElButton
        >
        <ElButton
          v-if="item.installed"
          link
          :icon="Delete"
          :title="'卸载' + item.name"
          :aria-label="'卸载' + item.name"
          :disabled="busy"
          @click="action(item, 'uninstall')"
        />
      </div>
    </article>
  </div>
  <ElDialog v-model="retainOpen" title="版本保留" width="min(420px,92vw)">
    <p class="m-0 mb-3 text-[var(--el-text-color-secondary)]">
      每个插件在制品库中保留的最新版本数量。当前运行的版本始终保留，不会被清理。
    </p>
    <ElForm label-position="top">
      <ElFormItem label="保留版本数（N）">
        <ElInputNumber v-model="retainDraft" :min="1" :max="20" step="1" step-strictly />
      </ElFormItem>
    </ElForm>
    <small class="text-[var(--el-text-color-secondary)]">默认为 3。保存后会立即清理多余的历史制品。</small>
    <template #footer>
      <ElButton @click="retainOpen = false">取消</ElButton>
      <ElButton type="primary" :loading="retainSaving" @click="saveRetain">保存</ElButton>
    </template>
  </ElDialog>
  <ElDialog :model-value="!!detail" width="min(480px,92vw)" :title="detail?.name" @close="focused = ''">
    <template v-if="detail">
      <span>{{ detail.id }} · v{{ detail.version }}</span>
      <p>{{ detail.description }}</p>
      <ElAlert
        v-if="dependents(detail).length"
        type="warning"
        :closable="false"
        title="如需停用或卸载，请先停用以下依赖方。"
      />
      <section v-for="group in groups" :key="group.title">
        <h4>{{ group.title }}</h4>
        <div v-for="id in group.ids" :key="id" class="mb-2">
          <button
            v-if="props.embedded"
            type="button"
            class="border-0 bg-transparent p-0 text-blue-500"
            @click="change('q', id); focused = ''"
          >{{ items.find((row) => row.id === id)?.name || id }}</button>
          <RouterLink v-else :to="{ path: '/market', query: { q: id } }" class="text-blue-500" @click="focused = ''">{{
            items.find((row) => row.id === id)?.name || id
          }}</RouterLink>
        </div>
      </section>
      <section class="mt-5">
        <div class="mb-3 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <h4 class="m-0">自动更新</h4>
            <small class="text-[var(--el-text-color-secondary)]">打开后上传新版本会自动切换；关闭则固定当前版本。</small>
          </div>
          <ElSwitch
            v-if="detail.installed"
            :model-value="detail.autoUpdate"
            :disabled="busy || data?.safe"
            :aria-label="'自动更新 ' + detail.name"
            @change="(value: boolean | string | number) => detail && onAutoUpdate(detail, value)"
          />
          <small v-else class="shrink-0 text-[var(--el-text-color-secondary)]">安装后可设置</small>
        </div>
        <div class="flex items-center justify-between mb-2">
          <h4 class="m-0">历史版本</h4>
          <small v-if="historyBusy" class="text-[var(--el-text-color-secondary)]">加载中…</small>
        </div>
        <ElAlert v-if="historyError" :title="historyError" type="error" :closable="false" />
        <div
          v-for="version in history"
          :key="version.sha256"
          class="flex items-center gap-3 rounded border border-solid border-[var(--el-border-color-lighter)] px-3 py-2 mb-2"
        >
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <strong>v{{ version.version }}</strong>
              <ElTag v-if="version.active" size="small" type="success">当前运行</ElTag>
              <ElTag v-else-if="version.installed" size="small" type="info">当前版本</ElTag>
              <ElTag size="small" effect="plain">{{ version.source }}</ElTag>
            </div>
            <small class="block mt-1 text-[var(--el-text-color-secondary)]">
              {{ version.sha256.slice(0, 12) }}
            </small>
          </div>
          <ElButton
            size="small"
            :type="version.active ? '' : 'primary'"
            :disabled="busy || data?.safe || version.active"
            @click="switchVersion(detail, version)"
          >{{ version.active ? '当前运行' : version.installed ? '启用此版本' : '切换到此版本' }}</ElButton>
        </div>
        <ElEmpty v-if="!historyBusy && !history.length && !historyError" description="暂无历史版本" />
      </section>
    </template>
  </ElDialog>
  </div>
</template>

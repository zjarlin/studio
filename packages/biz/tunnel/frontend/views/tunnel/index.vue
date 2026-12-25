<script setup lang="ts">
import { UiTag, UiButton, UiAlert, UiForm, UiFormItem, UiInput, UiSelect, UiOption, UiTable, UiTableColumn, UiEmpty, UiPagination } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 隧道门户（只读）。
 *
 * ## 它为什么只读
 *
 * 写一条登记会同时改 Caddy 站点、dnsmasq 片段、证书与云 DNS，失败要整体回滚并反向校验。
 * 那套逻辑在宿主机上的 `aio-plugin-tunnel` 里，是**唯一**一份实现（skill 里写明
 * 「不要再起第二套发布实现」）。本页的职责是把「现在有哪些站点、指向哪、是否生效」
 * 摆到平台里，并把要做的动作变成**可复制的命令**——而不是在浏览器里点一下就去改 DNS。
 *
 * ## 三态
 *
 * `unconfigured`（没接引擎）/ `unreachable`（接了连不上）/ `ready`。
 * 前两种都要能说清楚「怎么接」，否则页面看起来就是坏的。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  TunnelService,
  type TunnelListResult,
  type TunnelOverview,
  type TunnelQuery,
  type TunnelRow,
} from '@zjarlin/tunnel-ui/shared'
const route = useRoute()
const router = useRouter()
const service = useService(TunnelService)
const message = useMessage()
const loading = ref(false)
const data = ref<TunnelListResult | null>(null)
const lastError = ref('')
/** 已提交的筛选条件。全部落 URL：刷新 / 复制链接 / 后退恢复同一视图。 */
const filters = ref({
  search: typeof route.query.q === 'string' ? route.query.q : '',
  visibility: route.query.visibility === 'internal' || route.query.visibility === 'public'
    ? route.query.visibility
    : ('' as '' | 'internal' | 'public'),
  sort: (route.query.sort === 'visibility' || route.query.sort === 'host' || route.query.sort === 'port'
    ? route.query.sort
    : 'alias') as TunnelQuery['sort'],
  order: (route.query.order === 'desc' ? 'desc' : 'asc') as 'asc' | 'desc',
  page: Number(route.query.page) > 0 ? Number(route.query.page) : 1,
  pageSize: 50,
})
const overview = ref<TunnelOverview | null>(null)
const health = computed(() => data.value?.health ?? overview.value?.health ?? null)
/** 引擎全局配置只有 overview 带：list 只回分页表。 */
const snapshot = computed(() => overview.value?.snapshot ?? null)
const rows = computed<readonly TunnelRow[]>(() => data.value?.page.items ?? [])
const resolvedByEngine = computed(() => health.value?.availability === 'ready')
/** 可见性标签：auto 在注册表里已落成 internal/public，这里只做显示。 */
function visibilityLabel(row: TunnelRow): string {
  return row.visibility === 'public' ? '公网' : '内网'
}
/** 一条站点要执行的命令，直接复制到 182 上跑。 */
function commandOf(row: TunnelRow): string {
  return `aio-plugin-tunnel update ${row.alias} --host ${row.host} --port ${row.port} --scheme ${row.scheme} --note '${row.note.replace(/'/g, `'\\''`)}'`
}
async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制')
  } catch {
    message.warning('浏览器拒绝了剪贴板，请手动选择命令')
  }
}
function query(): TunnelQuery {
  return {
    ...(filters.value.search === '' ? {} : { search: filters.value.search }),
    ...(filters.value.visibility === '' ? {} : { visibility: filters.value.visibility }),
    ...(filters.value.sort === undefined ? {} : { sort: filters.value.sort }),
    order: filters.value.order,
    page: filters.value.page,
    pageSize: filters.value.pageSize,
  }
}
/** 已提交状态 → URL（只动本页拥有的键）。 */
function syncUrl(): void {
  const next: Record<string, string> = {}
  if (filters.value.search !== '') next.q = filters.value.search
  if (filters.value.visibility !== '') next.visibility = filters.value.visibility
  if (filters.value.sort !== 'alias') next.sort = String(filters.value.sort)
  if (filters.value.order !== 'asc') next.order = filters.value.order
  if (filters.value.page !== 1) next.page = String(filters.value.page)
  void router.replace({ query: next })
}
async function load(): Promise<void> {
  loading.value = true
  lastError.value = ''
  try {
    const [list, over] = await Promise.all([service.list(query()), service.overview()])
    data.value = list
    overview.value = over
  } catch (error) {
    lastError.value = error instanceof Error ? error.message : String(error)
  } finally {
    loading.value = false
  }
}
function search(): void {
  filters.value.page = 1
  syncUrl()
  void load()
}
function reset(): void {
  filters.value = { search: '', visibility: '', sort: 'alias', order: 'asc', page: 1, pageSize: 50 }
  syncUrl()
  void load()
}
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => [filters.value.visibility, filters.value.sort, filters.value.order, filters.value.page],
  () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => {
      syncUrl()
      void load()
    }, 150)
  },
)
onMounted(() => void load())
</script>
<template>
  <ContentWrap v-meta="{ parentName: '基础设施', name: '隧道门户', permission: 'infra:tunnel:read' }">
    <div class="tunnel">
      <header class="tunnel__head">
        <div>
          <h2 class="tunnel__title">隧道门户</h2>
          <p class="tunnel__sub">
            把「别名 + 内网端口」登记成 <code>https://&lt;别名&gt;.&lt;域名&gt;</code>。
            登记表是唯一真相源；本页只读，写入用宿主机上的 <code>aio-plugin-tunnel</code>。
          </p>
        </div>
        <div class="tunnel__actions">
          <UiTag v-if="health" :type="health.availability === 'ready' ? 'success' : 'warning'" effect="dark">
            {{ health.availability === 'ready' ? '引擎已连接' : health.availability === 'unconfigured' ? '未接入引擎' : '引擎不可达' }}
          </UiTag>
          <UiButton :loading="loading" @click="load">刷新</UiButton>
        </div>
      </header>
      <UiAlert
        v-if="health && health.availability !== 'ready'"
        class="tunnel__alert"
        type="warning"
        :closable="false"
        show-icon
        title="隧道面板没有连上引擎"
      >
        <p>{{ health.detail }}</p>
        <p class="tunnel__hint">
          在 182 上启用只读 agent：
          <code>aio-plugin-tunnel agent --home /root/DockerCompose/aio-tunnel --listen 172.18.0.1:8121 --token &lt;令牌&gt;</code>，
          再给本服务配 <code>TUNNEL_AGENT_URL=http://172.18.0.1:8121</code> 与 <code>TUNNEL_AGENT_TOKEN=&lt;同一令牌&gt;</code>。
        </p>
      </UiAlert>
      <UiAlert v-if="lastError" class="tunnel__alert" type="error" :closable="false" show-icon :title="lastError" />
      <section v-if="snapshot" class="tunnel__facts">
        <div><span>域名后缀</span><b>{{ snapshot.suffix || '—' }}</b></div>
        <div><span>本机地址</span><b>{{ snapshot.lanIp || '—' }}</b></div>
        <div><span>登记总数</span><b>{{ snapshot.total }}</b></div>
        <div><span>证书</span><b>{{ snapshot.providers.certificate || '—' }}</b></div>
        <div><span>云凭据</span><b>{{ snapshot.credentials.configured ? '已配置' : '未配置' }}</b></div>
        <div><span>注册表</span><b>{{ snapshot.registrySource || '—' }}</b></div>
      </section>
      <UiForm :inline="true" class="tunnel__filters" @submit.prevent>
        <UiFormItem label="检索">
          <UiInput v-model="filters.search" clearable placeholder="别名 / 域名 / 备注" class="!w-240px" @keyup.enter="search" />
        </UiFormItem>
        <UiFormItem label="可见性">
          <UiSelect v-model="filters.visibility" class="!w-140px">
            <UiOption label="全部" value="" />
            <UiOption label="内网" value="internal" />
            <UiOption label="公网" value="public" />
          </UiSelect>
        </UiFormItem>
        <UiFormItem label="排序">
          <UiSelect v-model="filters.sort" class="!w-140px">
            <UiOption label="别名" value="alias" />
            <UiOption label="可见性" value="visibility" />
            <UiOption label="主机" value="host" />
            <UiOption label="端口" value="port" />
          </UiSelect>
        </UiFormItem>
        <UiFormItem label="方向">
          <UiSelect v-model="filters.order" class="!w-110px">
            <UiOption label="升序" value="asc" />
            <UiOption label="降序" value="desc" />
          </UiSelect>
        </UiFormItem>
        <UiFormItem>
          <UiButton type="primary" plain @click="search">搜索</UiButton>
          <UiButton @click="reset">重置</UiButton>
        </UiFormItem>
      </UiForm>
      <UiTable v-loading="loading" :data="rows" border stripe class="tunnel__table">
        <UiTableColumn prop="alias" label="别名" min-width="120" />
        <UiTableColumn prop="fqdn" label="域名" min-width="200" />
        <UiTableColumn label="上游" min-width="220">
          <template #default="{ row }">{{ row.scheme }}://{{ row.host }}:{{ row.port }}</template>
        </UiTableColumn>
        <UiTableColumn label="可见性" width="90">
          <template #default="{ row }">
            <UiTag :type="row.visibility === 'public' ? 'success' : 'info'" size="small">
              {{ visibilityLabel(row) }}
            </UiTag>
          </template>
        </UiTableColumn>
        <UiTableColumn label="状态" width="110">
          <template #default="{ row }">
            <UiTag v-if="row.disabled" type="info" size="small">已停用</UiTag>
            <UiTag v-else-if="row.rendered" type="success" size="small">生效中</UiTag>
            <UiTag v-else type="warning" size="small">未渲染</UiTag>
          </template>
        </UiTableColumn>
        <UiTableColumn prop="note" label="备注" min-width="160" show-overflow-tooltip />
        <UiTableColumn label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <UiButton link type="primary" @click="copy(commandOf(row))">复制命令</UiButton>
          </template>
        </UiTableColumn>
        <template #empty>
          <UiEmpty :description="resolvedByEngine ? '没有匹配的登记' : '引擎未连接，无法读取登记表'" />
        </template>
      </UiTable>
      <div v-if="data" class="tunnel__foot">
        <span v-if="resolvedByEngine">共 {{ data.page.total }} 条 · 第 {{ data.page.page }} / {{ data.page.pages }} 页</span>
        <span v-else>共 0 条（引擎未连接）</span>
        <UiPagination
          v-model:current-page="filters.page"
          :page-size="filters.pageSize"
          :total="data.page.total"
          layout="prev, pager, next"
          :pager-count="5"
          :disabled="!resolvedByEngine"
        />
      </div>
      <section v-if="data?.relay" class="tunnel__relay">
        <h3>公网中继</h3>
        <p>
          <UiTag :type="data.relay.ok ? 'success' : 'danger'" size="small">{{ data.relay.ok ? '正常' : '有异常' }}</UiTag>
          <span class="tunnel__relay-detail">{{ data.relay.detail }}</span>
        </p>
      </section>
    </div>
  </ContentWrap>
</template>
<style scoped>
.tunnel { display: flex; flex-direction: column; gap: 14px; }
.tunnel__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.tunnel__title { margin: 0 0 4px; font-size: 18px; font-weight: 600; }
.tunnel__sub { margin: 0; color: var(--el-text-color-secondary); font-size: 13px; }
.tunnel__actions { display: flex; align-items: center; gap: 10px; white-space: nowrap; }
.tunnel__alert { margin: 0; }
.tunnel__hint { margin: 6px 0 0; font-size: 12px; line-height: 1.7; }
.tunnel__facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
.tunnel__facts > div { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border: 1px solid var(--el-border-color-lighter); border-radius: 6px; }
.tunnel__facts span { color: var(--el-text-color-secondary); font-size: 12px; }
.tunnel__facts b { font-weight: 600; font-size: 13px; word-break: break-all; }
.tunnel__foot { display: flex; align-items: center; justify-content: space-between; color: var(--el-text-color-secondary); font-size: 13px; }
.tunnel__relay h3 { margin: 0 0 6px; font-size: 14px; }
.tunnel__relay-detail { margin-left: 8px; font-size: 12px; color: var(--el-text-color-secondary); white-space: pre-wrap; }
.tunnel code { padding: 1px 5px; border-radius: 4px; background: var(--el-fill-color-light); font-size: 12px; }
</style>

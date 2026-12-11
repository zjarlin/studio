<script setup lang="ts">

import { TenantService } from '@zjarlin/system-tenant-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { TenantVO } from '@zjarlin/system-tenant-ui/shared'
// 全局租户切换器：租户是唯一的数据隔离维度（后端按 `visit-tenant-id` 头校验权限）。
//
// 只做三件事：读可切换租户列表、把选择写回会话、由会话修订号触发整页重建。
// 不在这里存第二份「当前租户」状态 —— 真相源始终是宿主会话（`getVisitTenantId`），
// 否则刷新页面、跨标签页切换后两处会不一致。
import { computed, ref, watch } from 'vue'
import { checkPermi, checkRole } from '@zjarlin/ui-ports/host'
import { getVisitTenantId, setVisitTenantId } from '@zjarlin/system-auth/port'
import { createTranslator } from '@zjarlin/i18n/host'
import { tenantSelectMessages } from './messages'
import type { TenantOption } from '../../shared/index.ts'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const tenant = useService(TenantService)

// 词条走宿主 i18n 端口（`@zjarlin/i18n/host` 的 createTranslator）：包内不直接 import vue-i18n，
// 否则换宿主时要额外声明一份 i18n 依赖；缺失的词条自动回落到本包自带的文案。
const tr = createTranslator()
const zh = tenantSelectMessages['zh-CN'] as Record<string, string>
const t = (key: string): string => tr(key, zh[key] ?? key)

const tenants = ref<TenantOption[]>([])
// 请求是否在途：既用来挡住并发，也用来决定下拉框该显示「加载中」还是「一条都没有」。
const busy = ref(false)
const error = ref('')
let loaded = false

// 只有「一条租户都还没拿到」才算 loading。
//
// 这条不是措辞偏好，是 Element Plus 的渲染约定：`loading` 为真时它会隐藏整个选项列表、
// 改渲染 `empty` 插槽（`select2.mjs`：`loading || filteredOptionsCount === 0 ? 渲染 empty`）。
// 于是「刷新」会变成「没有可切换的租户」——2026-11-21 用户在顶栏看到的就是这个：
// 输入框里明明写着「天津北玻」（说明列表早就取到了），点开下拉却只剩一句
// 「没有可切换的租户」。生产上 `/system/tenant/simple-list` 慢到 9~20 秒，
// 这段假空态就会**停留十几秒**，看起来就像租户被删了。
// 有缓存时刷新沿用旧列表，只有首次取数（或取数失败后重试）才显示加载态。
const loading = computed(() => busy.value && tenants.value.length === 0)

// 跨租户代访问只对持有 `GET:/system/tenant/**` 的主体开放（与后端 TENANT_VISIT_PERMISSION 对齐），
// 超管由 `checkRole` 自身兜底放行。没有权限时整个选择器不渲染。
const visible = computed(
  () => checkPermi(['GET:/system/tenant/**']) || checkRole(['super_admin'])
)

// 失败原因原样拼在文案后面：`createTranslator` 只接受固定兜底串，不做占位符替换。
const errorText = computed(() => `${t('tenant.error')}：${error.value}`)

const currentTenantLabel = computed(
  () => tenants.value.find((item) => item.id === String(getVisitTenantId() ?? ''))?.name ?? ''
)

async function load(force = false) {
  if (busy.value || (loaded && !force)) return
  busy.value = true
  error.value = ''
  try {
    const result = await tenant.getTenantList()
    const list = Array.isArray(result) ? result : []
    tenants.value = list.map((item: TenantVO) => ({
      id: String(item.id ?? ''),
      name: String(item.name ?? item.id ?? '')
    }))
    loaded = true
  } catch (cause) {
    error.value = String((cause as Error).message ?? cause)
  } finally {
    busy.value = false
  }
}

// 切换租户只需要写会话：`setVisitTenantId` 会递增 sessionRevision，
// 布局的 pageCacheKey 随之变化，所有已缓存页面按新租户重建，画布会话也会重连。
function selectTenant(id: string) {
  if (!id) return
  setVisitTenantId(id)
}

watch(visible, (value) => value && void load(), { immediate: true })
</script>

<template>
  <ElSelect
    v-if="visible"
    :model-value="String(getVisitTenantId() ?? '')"
    :placeholder="t('tenant.select')"
    :aria-label="t('tenant.select')"
    :loading="loading"
    :title="error || currentTenantLabel || t('tenant.select')"
    filterable
    class="tenant-select"
    @change="selectTenant"
    @visible-change="(open: boolean) => open && load(true)"
  >
    <ElOption
      v-for="tenant in tenants"
      :key="tenant.id"
      :label="tenant.name"
      :value="tenant.id"
    />
    <template #loading>
      <span>{{ t('tenant.loading') }}</span>
    </template>
    <template #empty>
      <span v-if="error">{{ errorText }}</span>
      <span v-else>{{ t('tenant.empty') }}</span>
    </template>
  </ElSelect>
</template>

<style scoped>
.tenant-select {
  width: 180px;
}
@media (max-width: 680px) {
  .tenant-select {
    width: 120px;
  }
}
</style>

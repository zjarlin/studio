<script setup lang="ts">

// 全局租户切换器：租户是唯一的数据隔离维度（后端按 `visit-tenant-id` 头校验权限）。
//
// 只做三件事：读可切换租户列表、把选择写回会话、由会话修订号触发整页重建。
// 不在这里存第二份「当前租户」状态 —— 真相源始终是宿主会话（`getVisitTenantId`），
// 否则刷新页面、跨标签页切换后两处会不一致。
import { computed, ref, watch, inject } from 'vue'
import { checkPermi, checkRole, createTranslator, getVisitTenantId, setVisitTenantId } from '@ui-kit/host'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { tenantSelectMessages } from './messages'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { tenant } = resolveSystemServices(inject)

interface TenantOption {
  id: string
  name: string
}

// 词条走宿主 i18n 端口（`@ui-kit/host` 的 createTranslator）：包内不直接 import vue-i18n，
// 否则换宿主时要额外声明一份 i18n 依赖；缺失的词条自动回落到本包自带的文案。
const tr = createTranslator()
const zh = tenantSelectMessages['zh-CN'] as Record<string, string>
const t = (key: string): string => tr(key, zh[key] ?? key)

const tenants = ref<TenantOption[]>([])
const loading = ref(false)
const error = ref('')
let loaded = false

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
  if (loading.value || (loaded && !force)) return
  loading.value = true
  error.value = ''
  try {
    const result = await tenant.getTenantList()
    const list = Array.isArray(result) ? result : []
    tenants.value = list.map((item: Record<string, unknown>) => ({
      id: String(item.id ?? ''),
      name: String(item.name ?? item.id ?? '')
    }))
    loaded = true
  } catch (cause) {
    error.value = String((cause as Error).message ?? cause)
  } finally {
    loading.value = false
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

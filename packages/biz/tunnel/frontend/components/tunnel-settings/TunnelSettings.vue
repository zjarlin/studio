<script setup lang="ts">
import { UiAlert, UiTag, UiButton, UiDescriptions, UiDescriptionsItem, UiTable, UiTableColumn } from '@zjarlin/ui-overlay'
import { onMounted, ref } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { TunnelHealth, TunnelOverview } from '../../../shared/models.ts'
import { TUNNEL_SETTING_FIELDS } from '../../../shared/settings.ts'
import { TunnelService } from '../../../shared/service.ts'

/**
 * 设置中心的「隧道门户」页签。
 *
 * 配置项的形状来自 `shared/settings.ts`（与后端 Zod schema 同一份键集合）；
 * 实际值只在服务端读取，页面只展示引擎 health 与快照里非机密的部分。
 * 没有 `infra:tunnel:read` 的用户会看到服务端 403 的文案，而不是伪造一个空表。
 */
defineOptions({ name: 'TunnelSettings' })

const service = useService(TunnelService)
const loading = ref(false)
const error = ref('')
const health = ref<TunnelHealth | null>(null)
const overview = ref<TunnelOverview | null>(null)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const value = await service.overview()
    overview.value = value
    health.value = value.health
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}

onMounted(() => void load())
</script>

<template>
  <div class="tunnel-settings">
    <p class="tunnel-settings__intro">
      隧道门户的只读接通参数。令牌与云凭据只在服务端读取，浏览器只拿引擎健康与 非机密快照；写入动作仍在宿主机上执行 <code>aio-plugin-tunnel</code>。
    </p>

    <UiAlert v-if="error" type="error" :closable="false" show-icon :title="error" class="mb-12px">
      <p>需要 <code>infra:tunnel:read</code> 才能读取引擎状态。</p>
    </UiAlert>

    <div class="tunnel-settings__status">
      <UiTag v-if="health" :type="health.availability === 'ready' ? 'success' : 'warning'" effect="dark">
        {{ health.availability === 'ready' ? '引擎已连接' : health.availability === 'unconfigured' ? '未接入引擎' : '引擎不可达' }}
      </UiTag>
      <span v-if="health?.detail" class="tunnel-settings__detail">{{ health.detail }}</span>
      <UiButton :loading="loading" @click="load">重新检测</UiButton>
    </div>

    <UiDescriptions v-if="overview?.snapshot" :column="2" border class="mb-12px">
      <UiDescriptionsItem label="域名后缀">{{ overview.snapshot.suffix || '—' }}</UiDescriptionsItem>
      <UiDescriptionsItem label="本机地址">{{ overview.snapshot.lanIp || '—' }}</UiDescriptionsItem>
      <UiDescriptionsItem label="注册表">{{ overview.snapshot.registrySource || '—' }}</UiDescriptionsItem>
      <UiDescriptionsItem label="证书">{{ overview.snapshot.providers.certificate || '—' }}</UiDescriptionsItem>
      <UiDescriptionsItem label="云凭据">{{ overview.snapshot.credentials.configured ? '已配置' : '未配置' }}</UiDescriptionsItem>
      <UiDescriptionsItem label="登记总数">{{ overview.snapshot.total }}</UiDescriptionsItem>
    </UiDescriptions>

    <UiTable :data="TUNNEL_SETTING_FIELDS" border stripe size="small">
      <UiTableColumn prop="key" label="环境键" min-width="220" />
      <UiTableColumn prop="title" label="含义" min-width="160" />
      <UiTableColumn label="必填" width="80">
        <template #default="{ row }">{{ row.required ? '是' : '否' }}</template>
      </UiTableColumn>
      <UiTableColumn prop="description" label="说明" min-width="320" />
    </UiTable>
  </div>
</template>

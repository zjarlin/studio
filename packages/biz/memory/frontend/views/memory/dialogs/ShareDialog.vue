<script setup lang="ts">
import { UiAlert, UiInputNumber, UiButton, UiInput } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 分享记录：生成 / 复制 / 撤销外链。
 *
 * 有效期用「天」输入（1..365），换算成秒传给后端（后端接受 5 分钟..365 天）。
 * 展示地址是 `apiBase + path` —— 裸 `path` 缺 `API_PREFIX`，在站点根上是 404。
 */
import { computed, ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MemoryService, type ShareLink } from '@zjarlin/memory-ui/shared'
import { appConfig } from '@zjarlin/config-center/host'
import { formatTime } from '../public'
import { shareUrl } from '../public'
defineOptions({ name: 'MemoryShareDialog' })
const props = defineProps<{ modelValue: boolean; sourceId: string; canEdit: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const service = useService(MemoryService)
const message = useMessage()
const link = ref<ShareLink | null>(null)
const days = ref(1)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const url = computed(() => {
  if (link.value === null) return ''
  try {
    const target = shareUrl(appConfig.apiBase, link.value.path)
    // 同源部署时 `apiBase` 是根相对路径（`/admin-api`）。地址栏里直接粘
    // `/admin-api/memory/share/…` 对收件人没有意义，复制出去必须是完整地址；
    // 绝对地址（反向代理/独立域名）原样用。
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(target) ? target : `${location.origin}${target}`
  } catch {
    return ''
  }
})
async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    link.value = await service.getShare(props.sourceId)
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '无法读取分享状态'
  } finally {
    loading.value = false
  }
}
watch(() => props.modelValue, (open) => {
  if (open) void load()
}, { immediate: true })
async function create(): Promise<void> {
  error.value = ''
  const value = days.value
  if (!Number.isInteger(value) || value < 1 || value > 365) {
    error.value = '有效期为 1 至 365 天'
    return
  }
  busy.value = true
  try {
    link.value = await service.createShare(props.sourceId, { expiresInSeconds: value * 86_400 })
    message.success('分享链接已生成')
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '生成分享链接失败'
    message.error(error.value)
  } finally {
    busy.value = false
  }
}
async function copy(): Promise<void> {
  if (url.value === '') return
  try {
    await navigator.clipboard.writeText(url.value)
    message.success('已复制链接')
  } catch {
    message.error('无法写入剪贴板，请手动复制')
  }
}
async function revoke(): Promise<void> {
  try {
    await message.confirm('现有链接将立即失效。', '撤销分享', { type: 'warning' })
  } catch {
    return
  }
  busy.value = true
  try {
    await service.revokeShare(props.sourceId)
    link.value = null
    message.success('已撤销分享')
  } catch (failure) {
    message.error(failure instanceof Error ? failure.message : '撤销失败')
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Dialog
    :model-value="modelValue"
    title="分享记录"
    :fullscreen="false"
    width="640px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="flex flex-col gap-3">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <div class="flex items-center gap-2 text-13px">
        <span>有效天数</span>
        <UiInputNumber v-model="days" :min="1" :max="365" :step="1" controls-position="right" />
        <UiButton type="primary" :loading="busy" :disabled="!canEdit" @click="create">生成分享链接</UiButton>
      </div>
      <UiInput :model-value="url" readonly placeholder="尚未生成分享链接">
        <template #append>
          <UiButton :disabled="url === ''" @click="copy">复制链接</UiButton>
        </template>
      </UiInput>
      <div class="text-12px text-[var(--el-text-color-secondary)]">
        <template v-if="link">有效期至 {{ formatTime(link.expiresAt) }}</template>
        <template v-else>尚未生成分享链接</template>
      </div>
      <div class="text-12px text-[var(--el-text-color-secondary)]">
        外链地址 = 站点地址 + 服务端分享路径；读者无需登录，秘密字段一律显示为占位符。
      </div>
    </div>
    <template #footer>
      <UiButton type="danger" plain :disabled="link === null || busy" @click="revoke">撤销分享</UiButton>
      <UiButton @click="emit('update:modelValue', false)">关闭</UiButton>
    </template>
  </Dialog>
</template>

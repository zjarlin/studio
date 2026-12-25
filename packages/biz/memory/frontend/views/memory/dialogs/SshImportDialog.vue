<script setup lang="ts">
import { UiAlert, UiSelect, UiOption, UiInput, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 从配对设备导入 SSH 配置。
 *
 * 设备通道未接入时后端直接回 `SSH_CHANNEL_MISSING`；这里把它当作**正常提示**展示
 * （而不是崩溃），因为「没有通道」是当前部署的已知事实。
 */
import { ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MemoryService, type SshDevice } from '@zjarlin/memory-ui/shared'
defineOptions({ name: 'MemorySshImportDialog' })
const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; saved: [] }>()
const service = useService(MemoryService)
const message = useMessage()
const devices = ref<SshDevice[]>([])
const devicesError = ref('')
const deviceId = ref('')
const busy = ref(false)
const error = ref('')
const loading = ref(false)
async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  devicesError.value = ''
  deviceId.value = ''
  try {
    devices.value = await service.listSshDevices()
  } catch (failure) {
    devicesError.value = failure instanceof Error ? failure.message : '无法读取配对设备'
  } finally {
    loading.value = false
  }
}
watch(() => props.modelValue, (open) => {
  if (open) void load()
}, { immediate: true })
async function submit(): Promise<void> {
  error.value = ''
  busy.value = true
  try {
    const result = await service.importSshHosts({ deviceId: deviceId.value })
    message.success(result.message)
    emit('saved')
    emit('update:modelValue', false)
  } catch (failure) {
    const text = failure instanceof Error ? failure.message : '导入失败'
    // 通道缺失时后端回的就是上面那条告警；再在同一个弹窗里贴一遍是噪音。
    if (text !== devicesError.value) error.value = text
    message.error(text)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Dialog
    :model-value="modelValue"
    title="从设备导入 SSH 配置"
    :fullscreen="false"
    width="620px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="flex flex-col gap-3">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <UiSelect
        v-if="devices.length"
        v-model="deviceId"
        placeholder="选择配对设备"
        class="w-full"
      >
        <UiOption v-for="item in devices" :key="item.id" :label="`${item.label} · ${item.status}`" :value="item.id" />
      </UiSelect>
      <!-- 通道未接入时取不到设备列表：与 SSH 主机编辑同一条顺序 —— 先给可填的
           字段，再说为什么没有现成选项。有设备列表时只保留下拉（ID 从列表选）。 -->
      <UiInput v-if="devices.length === 0" v-model="deviceId" placeholder="设备 ID（UUID）" />
      <UiAlert v-if="devicesError" :title="devicesError" type="warning" :closable="false" />
    </div>
    <template #footer>
      <UiButton @click="emit('update:modelValue', false)">取消</UiButton>
      <UiButton type="primary" :loading="busy" @click="submit">读取并导入</UiButton>
    </template>
  </Dialog>
</template>

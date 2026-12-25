<script setup lang="ts">
import { UiAlert, UiInput, UiInputNumber, UiSelect, UiOption, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * SSH 主机元数据编辑。
 *
 * 本仓没有设备通道（`SSH_CHANNEL_MISSING`），所以「配对设备」下拉取不到选项时
 * 直接显示原因，并允许手工填设备 ID（校验文案由后端给，前端不另写一套）。
 *
 * 校验规则不在页面重复：别名/主机名/端口/身份文件/代理互斥都由后端
 * `validateSshDraft` 判定，页面只做「非空 + 版本号」这类表单层约束。
 */
import { computed, ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MemoryService, type SshDevice, type SshHost } from '@zjarlin/memory-ui/shared'
defineOptions({ name: 'MemorySshEditorDialog' })
const props = defineProps<{ modelValue: boolean; hostId: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; saved: [] }>()
const service = useService(MemoryService)
const message = useMessage()
const alias = ref('')
const hostname = ref('')
const user = ref('')
const port = ref(22)
const identityFile = ref('default')
const proxyJump = ref('')
const proxyCommand = ref('')
const deviceId = ref('')
const version = ref(0)
const devices = ref<SshDevice[]>([])
const devicesError = ref('')
const hosts = ref<SshHost[]>([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const title = computed(() => props.hostId === '' ? '添加 SSH 主机' : '编辑 SSH 主机')
async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  devicesError.value = ''
  try {
    const [hostsResult, devicesResult] = await Promise.allSettled([
      service.listSshHosts(),
      service.listSshDevices(),
    ])
    if (hostsResult.status === 'fulfilled') hosts.value = hostsResult.value
    if (devicesResult.status === 'fulfilled') devices.value = devicesResult.value
    else devicesError.value = devicesResult.reason instanceof Error ? devicesResult.reason.message : '无法读取配对设备'
    const record = props.hostId === ''
      ? null
      : hosts.value.find((item) => item.id === props.hostId) ?? null
    if (props.hostId !== '' && record === null) throw new Error('SSH 主机不存在')
    alias.value = record?.alias ?? ''
    hostname.value = record?.hostname ?? ''
    user.value = record?.user ?? ''
    port.value = record?.port ?? 22
    identityFile.value = record?.identityFile ?? 'default'
    proxyJump.value = record?.proxyJump ?? ''
    proxyCommand.value = record?.proxyCommand ?? ''
    deviceId.value = record?.deviceId ?? ''
    version.value = record?.version ?? 0
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '无法读取 SSH 主机'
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
    const draft = {
      alias: alias.value,
      hostname: hostname.value,
      user: user.value,
      port: port.value,
      identityFile: identityFile.value,
      proxyJump: proxyJump.value,
      proxyCommand: proxyCommand.value,
      deviceId: deviceId.value,
      ...(props.hostId === '' ? {} : { version: version.value }),
    }
    if (props.hostId === '') await service.createSshHost(draft)
    else await service.updateSshHost(props.hostId, draft)
    emit('saved')
    emit('update:modelValue', false)
    message.success('SSH 主机配置已保存')
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '保存失败'
    message.error(error.value)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Dialog
    :model-value="modelValue"
    :title="title"
    :fullscreen="false"
    width="680px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="flex flex-col gap-3">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <div class="flex gap-3">
        <UiInput v-model="alias" placeholder="Alias（字母/数字/点/下划线/连字符）" />
        <UiInput v-model="hostname" placeholder="主机地址" />
      </div>
      <div class="flex gap-3">
        <UiInput v-model="user" placeholder="用户" />
        <UiInputNumber v-model="port" :min="1" :max="65535" controls-position="right" class="!w-160px" />
      </div>
      <UiInput v-model="identityFile" placeholder="身份文件（~/.ssh 下的文件名，缺省 default）" />
      <div class="flex gap-3">
        <UiInput v-model="proxyJump" placeholder="ProxyJump" />
        <UiInput v-model="proxyCommand" placeholder="ProxyCommand" />
      </div>
      <UiSelect v-if="devices.length" v-model="deviceId" placeholder="配对设备" class="w-full">
        <UiOption v-for="item in devices" :key="item.id" :label="`${item.label} · ${item.status}`" :value="item.id" />
      </UiSelect>
      <!-- 设备通道缺失时下拉为空：字段在前、原因在后 —— 先看到「该填什么」，
           再看到「为什么没有现成选项」，顺序反过来会像「先报错再让人填」。 -->
      <UiInput v-model="deviceId" placeholder="配对设备 ID（UUID，必填）" />
      <UiAlert
        v-if="devicesError"
        :title="devicesError"
        type="warning"
        :closable="false"
      />
      <div class="text-12px text-[var(--el-text-color-secondary)]">
        本仓仅维护主机元数据；写入/验证设备配置尚未接入（apply/verify 会明确提示）。
      </div>
    </div>
    <template #footer>
      <UiButton @click="emit('update:modelValue', false)">取消</UiButton>
      <UiButton type="primary" :loading="busy" @click="submit">保存</UiButton>
    </template>
  </Dialog>
</template>

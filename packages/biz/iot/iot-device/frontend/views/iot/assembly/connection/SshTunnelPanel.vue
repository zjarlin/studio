<template>
  <div class="ssh-tunnel">
    <div class="ssh-tunnel__head">
      <UiSwitch
        :model-value="enabled"
        active-text="经 SSH 隧道"
        @update:model-value="toggle"
      />
      <span class="ssh-tunnel__hint">设备在内网时，用一台能直连的 SSH 主机做端口转发</span>
    </div>
    <UiAlert
      v-if="targetError"
      :title="targetError"
      type="warning"
      :closable="false"
      show-icon
    />
    <template v-else-if="enabled">
      <UiRow :gutter="20">
        <UiCol :xs="24" :sm="12" :lg="6">
          <UiFormItem label="SSH 主机">
            <UiInput v-model="settings.host" placeholder="gateway.example.com" @change="apply" />
          </UiFormItem>
        </UiCol>
        <UiCol :xs="24" :sm="12" :lg="4">
          <UiFormItem label="端口">
            <UiInput v-model="settings.port" placeholder="22" @change="apply" />
          </UiFormItem>
        </UiCol>
        <UiCol :xs="24" :sm="12" :lg="7">
          <UiFormItem label="用户名">
            <UiInput v-model="settings.user" placeholder="iot" @change="apply" />
          </UiFormItem>
        </UiCol>
        <UiCol :xs="24" :sm="12" :lg="7">
          <UiFormItem label="密码">
            <UiInput
              v-model="settings.password"
              type="password"
              show-password
              placeholder="与私钥二选一"
              @change="apply"
            />
          </UiFormItem>
        </UiCol>
      </UiRow>
      <UiFormItem label="私钥">
        <UiInput
          v-model="settings.privateKey"
          :rows="3"
          type="textarea"
          placeholder="-----BEGIN OPENSSH PRIVATE KEY-----（与密码二选一）"
          @change="apply"
        />
      </UiFormItem>
      <UiRow :gutter="20">
        <UiCol :xs="24" :sm="12" :lg="12">
          <UiFormItem label="私钥口令">
            <UiInput
              v-model="settings.passphrase"
              type="password"
              show-password
              placeholder="私钥没有口令时留空"
              @change="apply"
            />
          </UiFormItem>
        </UiCol>
        <UiCol :xs="24" :sm="12" :lg="12">
          <UiFormItem label="主机指纹">
            <UiInput
              v-model="settings.fingerprint"
              placeholder="SHA256:…（留空则不校验）"
              @change="apply"
            />
          </UiFormItem>
        </UiCol>
      </UiRow>
      <UiAlert v-if="formError" :title="formError" type="error" :closable="false" show-icon />
    </template>
  </div>
</template>
<script setup lang="ts">
import { UiSwitch, UiAlert, UiRow, UiCol, UiFormItem, UiInput } from '@zjarlin/ui-overlay'
import { computed, reactive, ref, watch } from 'vue'
import {
  hasTunnel,
  readTunnel,
  tunnelFormError,
  tunnelTargetError,
  writeTunnel,
  type TunnelSettings
} from './tunnelParameters'

/**
 * SSH 隧道编辑器。参数写回连接地址的 `ssh.*` 查询参数，后端在建立 TCP 连接前
 * 建立本地端口转发；驱动本身不需要知道隧道存在，因此这里不新增任何协议概念。
 */
const model = defineModel<string>({ required: true })
const settings = reactive<TunnelSettings>(readTunnel(model.value))
const enabled = ref(hasTunnel(model.value))
// 目标地址可能要等用户先填完，切换开关时保留已输入的 SSH 参数便于取消再打开。
const saved = ref<TunnelSettings>({ ...settings })

const targetError = computed(() => tunnelTargetError(model.value))
const formError = computed(() => tunnelFormError(settings))

// 本组件自己写出的地址不再回灌表单，否则切换开关时刚输入的口令会被清掉。
let written = ''

watch(
  () => model.value,
  (value) => {
    if (value === written) return
    // 外部改动（切换协议、复用已有连接）时整体重读，避免残留上一条连接的凭据。
    enabled.value = hasTunnel(value)
    Object.assign(settings, readTunnel(value))
    saved.value = { ...settings }
  }
)

function write(address: string) {
  written = address
  model.value = address
}

function apply() {
  if (!enabled.value) return
  Object.assign(saved.value, settings)
  write(writeTunnel(model.value, settings))
}

function toggle(value: boolean) {
  enabled.value = value
  write(value ? writeTunnel(model.value, saved.value) : writeTunnel(model.value, {}))
}
</script>
<style scoped>
.ssh-tunnel {
  margin: 4px 0 16px;
  padding: 12px 16px 4px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}
.ssh-tunnel__head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.ssh-tunnel__hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>

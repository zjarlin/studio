<!-- 组件创建向导：组件 = 一种协议 + 一个物模型；键与标题由服务端派生，用户只需两步选择。 -->
<template>
  <el-dialog
    :model-value="true"
    :title="t('iotSetup.newComponent')"
    width="min(900px, 96vw)"
    append-to-body
    :close-on-click-modal="false"
    @close="emit('cancel')"
  >
    <el-steps :active="step" simple class="steps">
      <el-step :title="t('iotSetup.protocol')" />
      <el-step :title="t('iotSetup.model')" />
      <el-step :title="t('iotSetup.mapping')" />
    </el-steps>
    <el-alert v-if="error" :title="error" type="error" :closable="false" class="error" />
    <ProtocolSelect
      v-if="step === 0"
      :drivers="drivers"
      :model-value="protocol?.driverId"
      @update:model-value="selectProtocol"
    />
    <template v-else-if="step === 1">
      <el-form label-position="top">
        <el-form-item :label="t('iotSetup.model')">
          <el-select
            :model-value="modelId"
            filterable
            remote
            :remote-method="(query) => emit('search', query)"
            :placeholder="t('iotSetup.modelPlaceholder')"
            @update:model-value="selectModel"
          >
            <el-option
              v-for="item in models"
              :key="item.id"
              :value="item.id"
              :label="`${item.title} · v${item.version}`"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <el-alert :title="t('iotSetup.componentKeyHint', { title: derivedTitle })" type="info" :closable="false" />
    </template>
    <ComponentPointTemplate
      v-else
      :key="modelId"
      :model-value="properties"
      :document="document"
      :driver="driver"
      @update:model-value="properties = $event"
    />
    <template #footer>
      <el-button @click="emit('cancel')">{{ t('iotSetup.cancel') }}</el-button>
      <el-button v-if="step > 0" @click="step--">{{ t('iotSetup.previous') }}</el-button>
      <el-button type="primary" :loading="saving" @click="next">{{
        t(step === 2 ? 'iotSetup.save' : 'iotSetup.next')
      }}</el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ComponentDefinition, ComponentProperty, DriverDescriptor, ModelDocument } from './types'
import ProtocolSelect from './ProtocolSelect.vue'
import ComponentPointTemplate from './ComponentPointTemplate.vue'
const props = defineProps<{
  drivers: DriverDescriptor[]
  models: ModelDocument[]
  /** 编辑已有组件时预填协议、物模型、标题与模板点位。 */
  initial?: ComponentDefinition
}>()
const emit = defineEmits<{
  apply: [component: ComponentDefinition]
  cancel: []
  search: [query: string]
}>()
const { t } = useI18n()
const step = ref(props.initial ? 1 : 0)
const error = ref('')
const saving = ref(false)
const protocol = ref<{ driverId: string; protocolCode: string } | undefined>(
  props.initial ? { ...props.initial.protocol } : undefined
)
const modelId = ref(props.initial?.modelId ?? '')
const properties = ref<ComponentProperty[]>([...(props.initial?.protocol.properties ?? [])])
const driver = computed(() =>
  props.drivers.find((item) => item.driverId === protocol.value?.driverId)
)
const document = computed(() => props.models.find((model) => model.id === modelId.value))
/** 标题默认「协议 + 物模型」，用户不改就不用起名。 */
const derivedTitle = computed(() =>
  [driver.value?.name, document.value?.title].filter(Boolean).join(' · ')
)
/**
 * 组件名不手填：默认「协议 · 物模型」，服务端也按同一规则派生。
 * 编辑时只要协议和物模型没换，就沿用原标题，避免改地址顺手把名字改掉。
 */
const title = computed(() => {
  const initial = props.initial
  if (!initial) return derivedTitle.value
  const unchanged =
    initial.modelId === modelId.value && initial.protocol.driverId === protocol.value?.driverId
  return unchanged && initial.title ? initial.title : derivedTitle.value
})
function selectProtocol(id: string) {
  const next = props.drivers.find((item) => item.driverId === id)
  if (!next) return
  protocol.value = { driverId: next.driverId, protocolCode: next.code }
  properties.value = []
  error.value = ''
}
function selectModel(id: string) {
  modelId.value = id
  properties.value = []
  error.value = ''
}
function next() {
  error.value = ''
  if (step.value === 0) {
    if (!protocol.value) {
      error.value = t('iotSetup.chooseProtocolFirst')
      return
    }
    step.value = 1
    return
  }
  if (step.value === 1) {
    if (!modelId.value) {
      error.value = t('iotSetup.chooseModelFirst')
      return
    }
    step.value = 2
    return
  }
  if (!properties.value.length) {
    error.value = t('iotSetup.needOnePoint')
    return
  }
  saving.value = true
  emit('apply', {
    id: props.initial?.id ?? '',
    key: props.initial?.key ?? '',
    title: title.value,
    modelId: modelId.value,
    protocol: { ...protocol.value!, properties: properties.value }
  })
}
defineExpose({ saved: () => (saving.value = false), fail: (message: string) => ((saving.value = false), (error.value = message)) })
</script>
<style scoped>
.steps {
  margin-bottom: 20px;
}
.error {
  margin-bottom: 16px;
}
.el-select {
  width: 100%;
}
</style>

<template>
  <el-dialog
    :model-value="true"
    :title="draft.title || t('iotSetup.addComponent')"
    width="min(1060px, 96vw)"
    append-to-body
    :close-on-click-modal="false"
    @close="emit('cancel')"
  >
    <el-steps :active="step" simple class="steps"
      ><el-step :title="t('iotSetup.basic')" /><el-step :title="t('iotSetup.protocol')" /><el-step
        :title="t('iotSetup.mapping')"
    /></el-steps>
    <el-alert v-if="error" :title="error" type="error" :closable="false" class="error" />
    <el-form v-if="step === 0" label-position="top" class="fields">
      <el-form-item :label="t('iotSetup.model')" class="fields-full"
        ><el-select
          :model-value="draft.modelId"
          filterable
          remote
          :remote-method="(query) => emit('search', query)"
          :placeholder="t('iotSetup.modelPlaceholder')"
          :aria-label="t('iotSetup.model')"
          @update:model-value="selectModel"
        >
          <el-option
            v-for="item in models"
            :key="item.id"
            :value="item.id"
            :label="`${item.title} · v${item.version}`"
          /> </el-select
      ></el-form-item>
      <el-form-item :label="t('iotSetup.componentName')" class="fields-full"
        ><el-input v-model="draft.title" :aria-label="t('iotSetup.componentName')"
      /></el-form-item>
      <el-form-item :label="t('iotSetup.componentKey')"
        ><el-input
          :model-value="draft.key"
          readonly
          :placeholder="t('iotSetup.keysAfterModel')"
          :aria-label="t('iotSetup.componentKey')"
        /><span class="hint">{{ keyHint }}</span></el-form-item
      >
      <el-form-item :label="t('iotSetup.instanceKey')"
        ><el-input
          :model-value="draft.instanceKey"
          readonly
          :placeholder="t('iotSetup.keysAfterModel')"
          :aria-label="t('iotSetup.instanceKey')"
        /><span class="hint">{{ instanceHint }}</span></el-form-item
      >
    </el-form>
    <ProtocolPicker
      v-else-if="step === 1"
      :drivers="drivers"
      :model-value="draft.protocol?.driverId"
      @update:model-value="selectProtocol"
    />
    <ComponentPointTemplate
      v-else-if="draft.protocol"
      v-model="draft.protocol.properties"
      :document="document"
      :driver="driver"
    />
    <template #footer>
      <el-button @click="emit('cancel')">{{ t('iotSetup.cancel') }}</el-button>
      <el-button v-if="step > 0" @click="previous">{{ t('iotSetup.previous') }}</el-button>
      <el-button type="primary" @click="next">{{
        t(step === 2 ? 'iotSetup.done' : 'iotSetup.next')
      }}</el-button>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import type { ComponentInstance, DriverDescriptor, ModelDocument } from './types'
import ProtocolPicker from './ProtocolPicker.vue'
import ComponentPointTemplate from './ComponentPointTemplate.vue'
import { componentKeyFromModel, nextInstanceKey } from './componentKeys.mjs'
const props = defineProps<{
  component: ComponentInstance
  models: ModelDocument[]
  drivers: DriverDescriptor[]
  existingKeys: string[]
  /** 新组件由模型推导键；编辑已有组件时锁定原键，保持点位前缀与历史身份。 */
  autoKeys?: boolean
}>()
const emit = defineEmits<{
  apply: [component: ComponentInstance]
  cancel: []
  search: [query: string]
}>()
const { t } = useI18n()
const draft = ref<ComponentInstance>(JSON.parse(JSON.stringify(props.component)))
const step = ref(0)
const error = ref('')
const document = computed(() => props.models.find((model) => model.id === draft.value.modelId))
const driver = computed(() =>
  props.drivers.find((item) => item.driverId === draft.value.protocol?.driverId)
)
/** 编辑已有组件时键已固化在点位前缀里，提示改为「保持不变」而不是「自动生成」。 */
const keyHint = computed(() =>
  t(props.autoKeys ? 'iotSetup.componentKeyHint' : 'iotSetup.keysLockedHint')
)
const instanceHint = computed(() =>
  t(props.autoKeys ? 'iotSetup.instanceKeyHint' : 'iotSetup.keysLockedHint')
)
/**
 * 组件键跟随所选模型键，实例键在该组件键下取最小空闲序号。
 * 只对新组件生效：已有组件的键是点位前缀，改键会让绑定和历史对不上。
 */
function deriveKeys(model: ModelDocument | undefined) {
  if (!model || !props.autoKeys) return
  const key = componentKeyFromModel(model.key)
  draft.value.key = key
  draft.value.instanceKey = nextInstanceKey(key, props.existingKeys)
}
function previous() {
  step.value--
  error.value = ''
}
async function selectModel(id: string) {
  if (id === draft.value.modelId) return
  if (draft.value.connectionId) {
    error.value = t('iotSetup.boundComponent')
    return
  }
  if (draft.value.protocol?.properties.length) {
    try {
      await ElMessageBox.confirm(t('iotSetup.changeModel'), t('iotSetup.model'))
    } catch {
      return
    }
  }
  draft.value.modelId = id
  deriveKeys(props.models.find((item) => item.id === id))
  if (draft.value.protocol) draft.value.protocol.properties = []
}
async function selectProtocol(id: string) {
  if (id === draft.value.protocol?.driverId) return
  if (draft.value.connectionId) {
    error.value = t('iotSetup.boundComponent')
    return
  }
  if (draft.value.protocol?.properties.length) {
    try {
      await ElMessageBox.confirm(t('iotSetup.changeProtocol'), t('iotSetup.protocol'))
    } catch {
      return
    }
  }
  const next = props.drivers.find((item) => item.driverId === id)
  if (next)
    draft.value.protocol = {
      driverId: next.driverId,
      protocolCode: next.code,
      properties: []
    }
  error.value = ''
}
function next() {
  error.value = ''
  const value = draft.value
  const key = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/
  if (
    !value.title.trim() ||
    !key.test(value.key) ||
    !key.test(value.instanceKey) ||
    !value.modelId ||
    (step.value > 0 && !driver.value)
  ) {
    error.value = t('iotSetup.incomplete')
    return
  }
  if (props.existingKeys.includes(`${value.key}.${value.instanceKey}`)) {
    error.value = t('iotSetup.duplicate')
    return
  }
  if (step.value < 2) {
    step.value++
    return
  }
  if (
    value.protocol?.properties.some(
      (point) => !Number.isFinite(point.scale) || !Number.isFinite(point.offset)
    )
  ) {
    error.value = t('iotSetup.invalidMapping')
    return
  }
  emit('apply', value)
}
</script>
<style scoped>
.steps {
  margin-bottom: 20px;
}
.error {
  margin-bottom: 16px;
}
.fields-full {
  grid-column: 1 / -1;
}
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
}
.el-select {
  width: 100%;
}
@media (max-width: 600px) {
  .fields {
    grid-template-columns: 1fr;
  }
}
</style>

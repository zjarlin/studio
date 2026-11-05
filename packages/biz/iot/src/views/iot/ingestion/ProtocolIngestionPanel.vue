<template>
  <section
    v-loading="state.busy.value"
    class="ingestion-panel"
    :aria-label="t('iotIngestion.title')"
  >
    <header class="section-heading">
      <strong>{{ t('iotIngestion.title') }}</strong>
      <el-button plain :disabled="!state.ready.value" @click="addConnection">{{
        t('iotIngestion.addConnection')
      }}</el-button>
    </header>
    <el-alert
      v-if="state.failure.value"
      :title="state.failure.value"
      type="error"
      :closable="false"
    />
    <p v-if="!state.connections.value.length && state.ready.value" class="empty-state">
      {{ t('iotIngestion.noConnections') }}
    </p>
    <template v-if="state.connections.value.length">
      <el-select
        :model-value="state.selected.value"
        @update:model-value="selectConnection"
        :aria-label="t('iotIngestion.connection')"
        class="connection-picker"
      >
        <el-option
          v-for="(connection, index) in state.connections.value"
          :key="connection.key"
          :value="connection.key"
          :label="`${index + 1}. ${state.title(connection)}`"
        />
      </el-select>
      <template v-if="active">
        <div class="context-bar">
          <span>{{ t('iotIngestion.context') }}</span>
          <el-select
            :model-value="active.capabilityKey || genericKey"
            :aria-label="t('iotIngestion.codec')"
            @update:model-value="state.changeProtocol(active!, $event === genericKey ? null : $event)"
          >
            <el-option :label="t('iotIngestion.generic')" :value="genericKey" />
            <el-option
              v-for="item in state.capabilities.value"
              :key="item.capabilityKey"
              :value="item.capabilityKey"
              :label="`${item.displayName} · ${item.transport}`"
            />
          </el-select>
          <el-tag v-if="transport" size="small">{{ transport }}</el-tag>
          <el-switch
            v-model="active.status"
            :active-value="1"
            :inactive-value="0"
            :aria-label="t('iotIngestion.enabled')"
          />
          <el-button type="danger" text @click="state.remove(active)">{{
            t('iotIngestion.remove')
          }}</el-button>
        </div>
        <el-form v-if="state.connectionSchema(active)" label-position="top">
          <SchemaFields
            :key="`${renderRevision}:${active.key}:${active.capabilityKey}`"
            v-model="active.configuration"
            :schema="state.connectionSchema(active)!"
            :show-errors="showErrors"
            @validity="invalid[active!.key] = !$event"
            @draft="draftEdited = true"
          />
        </el-form>
        <el-alert v-else :title="t('iotIngestion.unavailable')" type="error" :closable="false" />
        <header class="section-heading">
          <strong>{{ t('iotIngestion.mapping') }}</strong>
          <el-button plain @click="state.addThing">{{ t('iotIngestion.addMapping') }}</el-button>
        </header>
        <p v-if="!state.activeThings.value.length" class="empty-state">
          {{ t('iotIngestion.noMappings') }}
        </p>
        <div v-for="thing in state.activeThings.value" :key="thing.key" class="mapping-card">
          <div class="context-bar">
            <el-select
              :model-value="thing.thingModelId || undefined"
              filterable
              :aria-label="t('iotIngestion.model')"
              :placeholder="t('iotIngestion.selectModel')"
              @update:model-value="state.selectModel(thing, $event)"
            >
              <el-option
                v-for="model in state.models.value"
                :key="model.id"
                :value="model.id"
                :label="model.name || model.identifier || String(model.id)"
              />
            </el-select>
            <el-tag size="small" type="info">{{
              state.capability(thing.capabilityKey)?.displayName ||
              thing.capabilityKey ||
              t('iotIngestion.generic')
            }}</el-tag>
            <el-switch
              v-model="thing.status"
              :active-value="1"
              :inactive-value="0"
              :aria-label="t('iotIngestion.enabled')"
            />
            <el-button type="danger" text @click="state.remove(thing)">{{
              t('iotIngestion.remove')
            }}</el-button>
          </div>
          <span v-if="showErrors && !thing.thingModelId" class="field-error" role="alert">{{
            t('iotIngestion.selectModel')
          }}</span>
          <el-form v-if="state.bindingSchema(thing)" label-position="top">
            <SchemaFields
              :key="`${renderRevision}:${thing.key}:${thing.capabilityKey}`"
              v-model="thing.configuration"
              :schema="state.bindingSchema(thing)!"
              :show-errors="showErrors"
              @validity="invalid[thing.key] = !$event"
              @draft="draftEdited = true"
            />
          </el-form>
          <el-alert v-else :title="t('iotIngestion.unavailable')" type="error" :closable="false" />
        </div>
        <ProtocolPreview :key="active.key" :connection="active" :record="record" />
      </template>
    </template>
    <div v-for="thing in state.orphanThings.value" :key="thing.key" class="context-bar">
      <span class="field-error"
        >{{ state.modelTitle(thing.thingModelId) }} · {{ t('iotIngestion.selectConnection') }}</span
      >
      <el-select
        v-model="thing.localConnectionKey"
        :aria-label="t('iotIngestion.selectConnection')"
      >
        <el-option
          v-for="connection in state.connections.value"
          :key="connection.key"
          :value="connection.key"
          :label="state.title(connection)"
        />
      </el-select>
      <el-button type="danger" text @click="state.remove(thing)">{{
        t('iotIngestion.remove')
      }}</el-button>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useI18n } from 'vue-i18n'
import type { WorkspaceOwner } from '@iot/components/DetailWorkspacePanel/registry'
import SchemaFields from './SchemaFields.vue'
import ProtocolPreview from './ProtocolPreview.vue'
import { useIngestionConfiguration } from './useIngestionConfiguration'
const props = defineProps<{
  owner: WorkspaceOwner
  record?: Record<string, unknown>
}>()
const { t } = useI18n()
const genericKey = '__generic_mapping__'
const state = useIngestionConfiguration(props.owner)
const active = state.active
const renderRevision = ref(0)
const showErrors = ref(false)
const draftEdited = ref(false)
const invalid = reactive<Record<string, boolean>>({})
const dirty = computed(() => state.dirty.value || draftEdited.value)
const transport = computed(
  () =>
    state.capability(active.value?.capabilityKey)?.transport ||
    active.value?.configuration.transport
)
watch(() => [active.value?.key, active.value?.capabilityKey], () => { showErrors.value = false })
function canSwitchConnection() {
  if (
    draftEdited.value &&
    active.value &&
    [active.value.key, ...state.activeThings.value.map((item) => item.key)].some(
      (key) => invalid[key]
    )
  ) {
    showErrors.value = true
    ElMessage.error(t('iotIngestion.validationFailed'))
    return false
  }
  return true
}
function selectConnection(key: string) {
  if (canSwitchConnection()) {
    state.selected.value = key
  }
}
function addConnection() {
  if (canSwitchConnection()) {
    state.addConnection()
  }
}
function validate() {
  showErrors.value = true
  const keys = [...state.connections.value, ...state.things.value].map((item) => item.key)
  if (state.valid() && !keys.some((key) => invalid[key])) return true
  ElMessage.error(t('iotIngestion.validationFailed'))
  return false
}
async function save() {
  if (!validate()) return false
  const saved = await state.save()
  if (saved) draftEdited.value = false
  return saved
}
async function load() {
  await state.load()
  if (!state.ready.value) return
  draftEdited.value = false
  renderRevision.value++
  showErrors.value = false
  for (const key of Object.keys(invalid)) delete invalid[key]
}
defineExpose({ dirty, validate, save, load })
onMounted(load)
</script>
<style scoped>
.ingestion-panel {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.section-heading,
.context-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.section-heading {
  justify-content: space-between;
}
.context-bar {
  padding-bottom: 12px;
}
.context-bar > .el-select {
  width: min(320px, 100%);
}
.connection-picker {
  max-width: 480px;
}
.mapping-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  padding: 14px;
}
.empty-state {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.field-error {
  color: var(--el-color-danger);
  font-size: 13px;
}
</style>

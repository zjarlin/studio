<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import request from '../host/request'
import { useI18n } from '../host/i18n'
import type { ScadaImportBinding, ScadaImportBindingView } from './desktop'

const props = defineProps<{
  projectId: string
  bindings: ScadaImportBindingView[]
  modelValue: ScadaImportBinding[]
  disabled: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: ScadaImportBinding[]] }>()
const { t } = useI18n()
const devices = ref<{ id: string; name: string }[]>([])
const points = ref(new Map<string, { key: string }[]>())
const loading = new Set<string>()
const error = ref('')
const identity = (row: ScadaImportBinding) => JSON.stringify([row.sourceDeviceId, row.sourceKey])
const selections = computed(() => new Map(props.modelValue.map((row) => [identity(row), row])))
const selection = (row: ScadaImportBindingView) => selections.value.get(identity(row)) ?? row
const label = (row: ScadaImportBindingView) => row.assets.join(' / ') + ' · ' + row.sourceKey
let disposed = false
let searchId = 0

function update(row: ScadaImportBindingView, deviceId: string, key: string) {
  const next = props.modelValue.filter((item) => identity(item) !== identity(row))
  next.push({ sourceDeviceId: row.sourceDeviceId, sourceKey: row.sourceKey, deviceId, key })
  emit('update:modelValue', next)
}

async function searchDevices(keyword = '') {
  const current = ++searchId
  try {
    const result = await request.get<{ list: { id: string; name: string }[] }>({
      url: '/iot/device/page',
      params: {
        projectId: props.projectId,
        pageNo: 1,
        pageSize: 50,
        deviceName: keyword || undefined
      }
    })
    if (disposed || current !== searchId) return
    const selected = devices.value.filter((device) =>
      props.modelValue.some((row) => row.deviceId === String(device.id))
    )
    devices.value = [
      ...new Map(
        [...selected, ...result.list].map((device) => [String(device.id), device])
      ).values()
    ]
  } catch (cause) {
    if (!disposed && current === searchId) error.value = String((cause as Error).message ?? cause)
  }
}

async function loadPoints(id: string) {
  if (!id || points.value.has(id) || loading.has(id)) return
  const project = props.projectId
  loading.add(id)
  error.value = ''
  try {
    const result = await request.get<{ configuration: { properties: { key: string }[] } }>({
      url: '/iot/device/assembly',
      params: { id }
    })
    if (!disposed && project === props.projectId)
      points.value.set(id, result.configuration.properties)
  } catch (cause) {
    if (!disposed && project === props.projectId)
      error.value = String((cause as Error).message ?? cause)
  } finally {
    loading.delete(id)
  }
}

watch(
  () => props.projectId,
  () => {
    points.value.clear()
    void searchDevices()
  },
  { immediate: true }
)
watch(
  () => props.modelValue,
  (rows) => {
    for (const id of new Set(rows.map((row) => row.deviceId))) void loadPoints(id)
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  disposed = true
  searchId++
})
</script>

<template>
  <section class="import-bindings" :aria-label="t('scada.importBindings')">
    <strong>{{ t('scada.importBindings') }}</strong>
    <p>{{ t('scada.importBindingsHint') }}</p>
    <ElAlert v-if="error" :title="error" type="error" :closable="false" />
    <div v-for="row in bindings" :key="identity(row)" class="binding-row">
      <span class="binding-source">{{ label(row) }}</span>
      <ElSelect
        :model-value="selection(row).deviceId"
        :disabled="disabled"
        filterable
        remote
        :remote-method="searchDevices"
        :placeholder="t('scada.bindingDevice')"
        :aria-label="t('scada.importTargetDevice', { point: label(row) })"
        @update:model-value="update(row, String($event), '')"
      >
        <ElOption
          v-for="device in devices"
          :key="device.id"
          :value="String(device.id)"
          :label="device.name"
        />
      </ElSelect>
      <ElSelect
        :model-value="selection(row).key"
        :disabled="disabled || !selection(row).deviceId"
        filterable
        :placeholder="t('scada.bindingPoint')"
        :aria-label="t('scada.importTargetPoint', { point: label(row) })"
        @visible-change="$event && loadPoints(selection(row).deviceId)"
        @update:model-value="update(row, selection(row).deviceId, String($event))"
      >
        <ElOption
          v-for="point in points.get(selection(row).deviceId) ?? []"
          :key="point.key"
          :value="point.key"
          :label="point.key"
        />
      </ElSelect>
    </div>
  </section>
</template>

<style scoped>
.import-bindings {
  margin: 16px 0;
}
.import-bindings p {
  color: var(--el-text-color-secondary);
}
.binding-row {
  display: grid;
  grid-template-columns: minmax(140px, 1fr) 1fr 1fr;
  gap: 8px;
  align-items: center;
  margin: 8px 0;
}
.binding-source {
  overflow-wrap: anywhere;
  font-size: 12px;
}
@media (max-width: 640px) {
  .binding-row {
    grid-template-columns: 1fr;
  }
}
</style>

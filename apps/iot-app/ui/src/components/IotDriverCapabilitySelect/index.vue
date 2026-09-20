<template>
  <el-select
    :model-value="selectedValue"
    :disabled="disabled"
    :loading="loading"
    :placeholder="placeholder"
    clearable
    filterable
    @update:model-value="handleUpdate"
    @visible-change="handleVisibleChange"
  >
    <el-option label="暂无" :value="NONE_VALUE">
      <div class="driver-option driver-option--none">
        <span class="driver-option__name">暂无</span>
        <span class="driver-option__meta">不绑定驱动能力</span>
      </div>
    </el-option>
    <el-option-group
      v-for="group in groupedCapabilities"
      :key="group.vendor"
      :label="group.vendor"
    >
      <el-option
        v-for="capability in group.capabilities"
        :key="driverCapabilityKey(capability)"
        :label="driverCapabilityLabel(capability)"
        :value="capability.protocolKey"
      >
        <div class="driver-option">
          <span class="driver-option__name">{{ capability.name }}</span>
          <span class="driver-option__meta">
            {{ capability.driverName }} / {{ transportLabel(capability.transportType) }}
          </span>
          <el-tag size="small" effect="plain">{{ capability.protocolKey }}</el-tag>
        </div>
      </el-option>
    </el-option-group>
  </el-select>
</template>

<script lang="ts" setup>
import { IotDriverApi, type IotDriverCapabilityGroupVO, type IotDriverCapabilityVO } from '@/api/iot/driver'

defineOptions({ name: 'IotDriverCapabilitySelect' })

const props = withDefaults(
  defineProps<{
    modelValue?: string
    disabled?: boolean
    placeholder?: string
  }>(),
  {
    modelValue: '',
    disabled: false,
    placeholder: '请选择驱动能力'
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const message = useMessage()
const loading = ref(false)
const loaded = ref(false)
const groupedCapabilities = ref<IotDriverCapabilityGroupVO[]>([])
const NONE_VALUE = '__IOT_DRIVER_CAPABILITY_NONE__'
const selectedValue = computed(() => props.modelValue || NONE_VALUE)

const loadCapabilities = async () => {
  if (loaded.value || loading.value) {
    return
  }
  loading.value = true
  try {
    groupedCapabilities.value = await IotDriverApi.getCapabilityGroupList()
    loaded.value = true
  } catch (error) {
    message.error('加载驱动能力失败')
    groupedCapabilities.value = []
  } finally {
    loading.value = false
  }
}

const handleVisibleChange = (visible: boolean) => {
  if (visible) {
    loadCapabilities()
  }
}

const handleUpdate = (value?: string) => {
  emit('update:modelValue', value === NONE_VALUE ? '' : value || '')
}

const driverCapabilityKey = (capability: IotDriverCapabilityVO) => {
  return `${capability.driverKey}:${capability.capabilityKey}:${capability.protocolKey}`
}

const transportLabel = (transportType?: string) => {
  const labels: Record<string, string> = {
    HTTP: 'HTTP',
    MQTT: 'MQTT',
    TCP: 'TCP',
    CUSTOM: '自定义'
  }
  return transportType ? labels[transportType] || transportType : '-'
}

const driverCapabilityLabel = (capability: IotDriverCapabilityVO) => {
  return `${capability.vendor || '未标厂家'} / ${capability.name} / ${capability.driverName} / ${capability.protocolKey}`
}

onMounted(loadCapabilities)
</script>

<style scoped lang="scss">
.driver-option {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) minmax(180px, 1.2fr) auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.driver-option--none {
  grid-template-columns: minmax(120px, 1fr) minmax(180px, 1.2fr);
}

.driver-option__name,
.driver-option__meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.driver-option__meta {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>

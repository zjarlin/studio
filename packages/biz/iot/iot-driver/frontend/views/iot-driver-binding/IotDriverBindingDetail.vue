<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <Dialog v-model="dialogVisible" title="查看连接配置" width="760">
    <UiDescriptions v-loading="loading" :column="2" border>
      <UiDescriptionsItem label="连接配置状态">
        <dict-tag type="common_status" :value="detail?.status" />
      </UiDescriptionsItem>
      <UiDescriptionsItem label="所属产品或设备节点">
        {{ detail?.ownerNodeId ?? '-' }}
      </UiDescriptionsItem>
      <UiDescriptionsItem label="专有编解码能力（可选）">
        {{ detail?.capabilityKey ?? '-' }}
      </UiDescriptionsItem>
      <UiDescriptionsItem label="能力版本（可选）">
        {{ detail?.capabilityVersion ?? '-' }}
      </UiDescriptionsItem>
    </UiDescriptions>
  </Dialog>
</template>

<script setup lang="ts">
import { UiDescriptions, UiDescriptionsItem } from '@zjarlin/ui-overlay'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DriverBindingService, type EntityId, type EntityRecord } from '../../../shared/index.ts'

defineOptions({ name: 'IotDriverBindingDetail' })

const bindingService = useService(DriverBindingService)

const dialogVisible = ref(false)
const loading = ref(false)
const detail = ref<EntityRecord>()

const open = async (id: EntityId) => {
  detail.value = undefined
  dialogVisible.value = true
  loading.value = true
  try {
    detail.value = await bindingService.getIotDriverBinding(id)
  } finally {
    loading.value = false
  }
}
defineExpose({ open })
</script>

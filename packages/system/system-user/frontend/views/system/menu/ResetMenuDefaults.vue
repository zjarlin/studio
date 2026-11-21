<script setup lang="ts">

import { ref, inject } from 'vue'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { useI18n, useMessage } from '@ui-kit/host'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { menu } = resolveSystemServices(inject)

const props = defineProps<{ menuId: number }>()
const emit = defineEmits<{ restored: [] }>()
const busy = ref(false)
const message = useMessage()
const { t } = useI18n()

async function restore() {
  busy.value = true
  try {
    const restored = await menu.resetMenuDefaults(props.menuId)
    if (restored) {
      message.success(t('common.updateSuccess'))
      emit('restored')
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-button :loading="busy" @click="restore">{{ t('menuMetadata.restoreDefaults') }}</el-button>
</template>

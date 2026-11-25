<script setup lang="ts">

import { ref } from 'vue'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { useMessage } from '@ui-kit/host'
import { useI18n } from '@zjarlin/i18n/host'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { menu } = resolveSystemServices()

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

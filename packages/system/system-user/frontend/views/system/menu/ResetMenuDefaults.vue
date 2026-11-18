<script setup lang="ts">
import { ref } from 'vue'
import * as MenuApi from '@zjarlin/system-api/system/menu'
import { useI18n, useMessage } from '@ui-kit/host'

const props = defineProps<{ menuId: number }>()
const emit = defineEmits<{ restored: [] }>()
const busy = ref(false)
const message = useMessage()
const { t } = useI18n()

async function restore() {
  busy.value = true
  try {
    const restored = await MenuApi.resetMenuDefaults(props.menuId)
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

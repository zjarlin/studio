<script setup lang="ts">

import { ref } from 'vue'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { useMessage } from '@ui-kit/host'
import { useI18n } from '@zjarlin/i18n/host'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { menu } = resolveSystemServices()

// 编号是 `BIGINT` 的字符串形态（`MenuVO.id` 允许 number 只为了兼容历史调用点）。
const props = defineProps<{ menuId: number | string }>()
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

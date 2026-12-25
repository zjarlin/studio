<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MenuService } from '@zjarlin/system-user-ui/shared'
import { ref } from 'vue'
import { useI18n } from '@zjarlin/i18n/host'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const menu = useService(MenuService)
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
  <UiButton :loading="busy" @click="restore">{{ t('menuMetadata.restoreDefaults') }}</UiButton>
</template>

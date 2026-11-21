<script setup lang="ts">
import { ref } from 'vue'
import LoginSettings from './LoginSettings.vue'
import LoginPreviewDialog from './LoginPreviewDialog.vue'

defineProps<{ loginPage?: boolean }>()
const emit = defineEmits<{ loading: [value: boolean] }>()
const previewVisible = ref(false)
</script>

<template>
  <LoginSettings
    :preview-available="!loginPage"
    @preview="previewVisible = true"
    @loading="emit('loading', $event)"
  />
  <LoginPreviewDialog v-if="!loginPage" v-model="previewVisible" />
</template>

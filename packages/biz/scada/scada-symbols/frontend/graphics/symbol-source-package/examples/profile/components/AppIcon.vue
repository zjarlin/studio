<script setup lang="ts">
import { computed } from 'vue'
import {
  ArrowRight,
  Calendar,
  CircleCheck,
  Delete,
  EditPen,
  InfoFilled,
  Key,
  Lock,
  Message,
  OfficeBuilding,
  Phone,
  Postcard,
  Refresh,
  Upload,
  User,
  WarningFilled
} from '@element-plus/icons-vue'

const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 16 })

// 图标依赖由多文件编译器按精确版本下载并静态内联，不在运行时访问外网。
const icons = {
  arrow: ArrowRight,
  calendar: Calendar,
  check: CircleCheck,
  delete: Delete,
  edit: EditPen,
  info: InfoFilled,
  key: Key,
  lock: Lock,
  message: Message,
  office: OfficeBuilding,
  phone: Phone,
  postcard: Postcard,
  refresh: Refresh,
  upload: Upload,
  user: User,
  warning: WarningFilled
}
const icon = computed(() => icons[props.name as keyof typeof icons] ?? InfoFilled)
</script>

<template>
  <component
    :is="icon"
    class="app-icon"
    :style="{ width: `${size}px`, height: `${size}px` }"
    aria-hidden="true"
  />
</template>

<style scoped>
.app-icon {
  display: block;
  flex: none;
}
</style>

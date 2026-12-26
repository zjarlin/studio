<script setup lang="ts">
withDefaults(defineProps<{ description?: string; imageSize?: number }>(), { description: '暂无数据', imageSize: 64 })
</script>

<template>
  <div class="bui-empty"><span class="bui-empty__mark" /><span>{{ description }}</span></div>
</template>

<script setup lang="ts">withDefaults(defineProps<{ span?: number; offset?: number }>(), { span: 24, offset: 0 })</script>
<template><div class="bui-col" :style="{ flex: `0 0 calc(${span / 24 * 100}% - 8px)`, maxWidth: `calc(${span / 24 * 100}% - 8px)`, marginLeft: offset ? `${offset / 24 * 100}%` : undefined }"><slot /></div></template>

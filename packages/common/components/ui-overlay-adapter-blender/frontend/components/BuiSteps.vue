<script setup lang="ts">withDefaults(defineProps<{ active?: number; finishStatus?: string; processStatus?: string; direction?: string }>(), { active: 0, finishStatus: 'finish', processStatus: 'process', direction: 'horizontal' })</script>
<template><div class="bui-steps" style="display:flex;gap:8px;align-items:center"><slot /></div></template>

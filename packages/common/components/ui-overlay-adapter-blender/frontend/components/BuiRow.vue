<script setup lang="ts">withDefaults(defineProps<{ gutter?: number; justify?: string; align?: string }>(), { gutter: 0, justify: 'start', align: 'stretch' })</script>
<template><div class="bui-row" :style="{ display: 'flex', flexWrap: 'wrap', gap: `${gutter}px`, justifyContent: justify, alignItems: align }"><slot /></div></template>

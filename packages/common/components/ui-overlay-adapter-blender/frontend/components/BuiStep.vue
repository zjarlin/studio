<script setup lang="ts">
import type { Component } from 'vue'
import { BuiIconBase } from '../icons'

withDefaults(defineProps<{ title?: string; description?: string; status?: string; icon?: unknown }>(), { title: '', description: '', status: '' })
</script>
<template><div class="bui-step" style="display:flex;align-items:center;gap:5px;color:var(--bui-muted);font-size:11px"><BuiIconBase v-if="typeof icon === 'string'" :name="icon" :size="14" /><component :is="icon as Component" v-else-if="icon" :size="14" /><span>{{ title }}</span><span v-if="description">· {{ description }}</span></div></template>

<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import type { HomeEntry } from '../data/home-content'

defineProps<{ entry: HomeEntry }>()
const emit = defineEmits<{ open: [path: string] }>()
</script>

<template>
  <button class="quick-card" type="button" :data-tone="entry.tone" @click="emit('open', entry.path)">
    <span class="quick-card__icon"><AppIcon :name="entry.icon" :size="20" /></span>
    <span class="quick-card__body">
      <strong class="quick-card__title">{{ entry.title }}</strong>
      <span class="quick-card__desc">{{ entry.description }}</span>
    </span>
    <span class="quick-card__link">
      {{ entry.action }}
      <AppIcon name="arrow" :size="13" />
    </span>
  </button>
</template>

<style scoped>
.quick-card {
  --tone: #3b82f6;
  --tone-soft: #eaf2ff;
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: auto auto;
  gap: 2px 11px;
  width: 100%;
  padding: 14px 16px;
  border: 1px solid #e1e9f4;
  border-radius: 12px;
  background: #fff;
  color: #17233a;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease;
}

.quick-card[data-tone='teal'] {
  --tone: #0ea5a4;
  --tone-soft: #e6f8f6;
}

.quick-card[data-tone='violet'] {
  --tone: #8b5cf6;
  --tone-soft: #f2ecff;
}

.quick-card:hover {
  border-color: color-mix(in srgb, var(--tone) 38%, #e1e9f4);
  box-shadow: 0 10px 22px rgba(21, 51, 92, 0.08);
  transform: translateY(-2px);
}

.quick-card:active {
  transform: translateY(0);
}

.quick-card:focus-visible {
  outline: 2px solid var(--tone);
  outline-offset: 2px;
}

.quick-card__icon {
  display: grid;
  grid-row: 1 / span 2;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--tone-soft);
  color: var(--tone);
}

.quick-card__body {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.quick-card__title {
  font-size: 13.5px;
  font-weight: 620;
  line-height: 1.4;
}

.quick-card__desc {
  color: #6b7a95;
  font-size: 11px;
  line-height: 1.6;
}

.quick-card__link {
  grid-column: 2;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 8px;
  color: var(--tone);
  font-size: 10.5px;
  font-weight: 600;
}

@media (max-width: 480px) {
  .quick-card {
    display: none;
  }
}
</style>

<template>
  <article class="device-tile" :class="`device-tile--${tone}`">
    <img src="@/assets/imgs/monitoring/Group 1142813303.png" alt="" />
    <strong>{{ name }}</strong>
    <span v-if="detail">{{ detail }}</span>
    <span v-if="status" class="device-tile__status">{{ status }}</span>
  </article>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    name: string
    detail?: string
    status?: string
    tone?: 'default' | 'start' | 'keep' | 'cool' | 'close'
  }>(),
  { tone: 'default' }
)
</script>

<style scoped>
.device-tile {
  display: flex;
  min-width: 86px;
  min-height: 124px;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  color: rgba(222, 240, 255, 0.94);
  font-size: 13px;
  text-align: center;
}

.device-tile img {
  width: 72px;
  height: 84px;
  object-fit: contain;
}

.device-tile strong {
  max-width: 110px;
  overflow: hidden;
  font-size: 14px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.device-tile__status {
  padding: 3px 9px;
  border: 1px solid rgba(181, 221, 255, 0.28);
  border-radius: 3px;
  color: rgba(222, 240, 255, 0.82);
  background: rgba(45, 87, 136, 0.65);
}

.device-tile--start .device-tile__status {
  border-color: rgba(255, 104, 105, 0.75);
  color: #ff8a8c;
  background: rgba(125, 35, 66, 0.7);
}

.device-tile--keep .device-tile__status {
  border-color: rgba(255, 171, 87, 0.72);
  color: #ffb76d;
  background: rgba(128, 77, 37, 0.7);
}

.device-tile--cool .device-tile__status {
  border-color: rgba(27, 177, 255, 0.72);
  color: #67cfff;
  background: rgba(9, 85, 150, 0.7);
}
</style>

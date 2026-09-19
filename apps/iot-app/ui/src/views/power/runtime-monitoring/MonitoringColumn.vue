<template>
  <article class="monitoring-column" :class="`monitoring-column--${tone}`">
    <header class="column-heading">
      <div>
        <h2>{{ title }}</h2>
        <p>{{ hint }}</p>
      </div>
      <span class="column-count">{{ devices.length }}</span>
    </header>
    <div class="column-body">
      <div v-if="devices.length === 0" class="column-empty">
        <strong>—</strong>
        <span>{{ empty }}</span>
      </div>
      <button v-for="device in devices" v-else :key="device.id" class="monitoring-device" type="button">
        <span class="device-status-dot"></span>
        <span class="monitoring-device__copy">
          <strong>{{ device.name || `设备 ${device.id}` }}</strong>
          <small>{{ device.categoryName || '未分类设备' }}</small>
        </span>
        <span class="monitoring-device__current">{{ device.currentAmpere == null ? '—' : `${device.currentAmpere} A` }}</span>
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import type { MonitoringDevice } from '@/api/power'

defineProps<{
  title: string
  hint: string
  tone: 'running' | 'startable' | 'blocked'
  devices: MonitoringDevice[]
  empty: string
}>()
</script>

<style scoped>
.monitoring-column {
  display: flex;
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid rgba(32, 158, 244, 0.82);
  border-top-width: 3px;
  border-radius: 5px;
  background: rgba(3, 36, 100, 0.65);
  box-shadow: inset 0 0 30px rgba(7, 86, 190, 0.13);
}

.monitoring-column--running {
  border-top-color: #11e77e;
}

.monitoring-column--startable {
  border-top-color: #20a6ff;
}

.monitoring-column--blocked {
  border-top-color: #ff9b3f;
}

.column-heading {
  display: flex;
  min-height: 82px;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
  box-sizing: border-box;
}

.column-heading h2 {
  margin: 0;
  color: #e2f2ff;
  font-size: 20px;
  font-weight: 600;
}

.column-heading p {
  margin: 5px 0 0;
  color: #638eb9;
  font-size: 13px;
}

.column-count {
  display: inline-grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid currentColor;
  border-radius: 50%;
  color: #6cc7ff;
  background: rgba(30, 150, 239, 0.32);
  font-size: 16px;
}

.monitoring-column--running .column-count {
  color: #2df4a0;
  background: rgba(17, 180, 117, 0.25);
}

.monitoring-column--blocked .column-count {
  color: #ffaf68;
  background: rgba(177, 91, 34, 0.3);
}

.column-body {
  min-height: 188px;
  flex: 1;
  margin: 0 18px 18px;
  padding: 14px;
  overflow: auto;
  border: 1px dashed rgba(76, 161, 231, 0.34);
  background: rgba(1, 23, 68, 0.36);
}

.column-empty {
  display: flex;
  height: 100%;
  min-height: 150px;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 18px;
  color: #5a86b2;
  text-align: center;
  font-size: 16px;
}

.column-empty strong {
  color: #5fa8da;
  font-size: 31px;
  font-weight: 400;
}

.monitoring-device {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  padding: 10px 6px;
  border: 0;
  border-bottom: 1px solid rgba(84, 158, 224, 0.18);
  color: #dceeff;
  cursor: pointer;
  background: transparent;
  text-align: left;
  font: inherit;
}

.monitoring-device:hover {
  background: rgba(37, 139, 225, 0.2);
}

.device-status-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: #2df4a0;
  box-shadow: 0 0 8px rgba(45, 244, 160, 0.7);
}

.monitoring-column--blocked .device-status-dot {
  background: #ffab56;
  box-shadow: 0 0 8px rgba(255, 171, 86, 0.7);
}

.monitoring-device__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 3px;
}

.monitoring-device__copy strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 500;
}

.monitoring-device__copy small {
  color: #77a8d3;
  font-size: 12px;
}

.monitoring-device__current {
  color: #b4dbf7;
  font-size: 13px;
  white-space: nowrap;
}
</style>

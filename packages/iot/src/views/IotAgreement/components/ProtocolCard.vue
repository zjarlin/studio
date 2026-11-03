<template>
  <el-card shadow="hover">
    <header class="card-head">
      <Icon icon="ep:connection" class="protocol-icon" />
      <h3>{{ driver.name }}</h3>
      <el-tag type="info" size="small">可用</el-tag>
    </header>
    <dl>
      <dt>协议编码</dt>
      <dd>{{ driver.code }}</dd>
      <dt>驱动标识</dt>
      <dd>{{ driver.driverId }}</dd>
      <template v-if="driver.transports?.length">
        <dt>传输方式</dt>
        <dd>{{ driver.transports.join(' / ') }}</dd>
      </template>
    </dl>
    <div class="operations" aria-label="支持的操作">
      <el-tag v-for="operation in driver.operations" :key="operation" size="small">
        {{ operationLabels[operation] ?? operation }}
      </el-tag>
    </div>
    <p v-if="driver.connectionExample">
      连接示例：<code>{{ driver.connectionExample }}</code>
    </p>
  </el-card>
</template>

<script setup lang="ts">
import type { DriverDescriptor } from '../../iot/assembly/types'

defineProps<{ driver: DriverDescriptor }>()
const operationLabels: Record<string, string> = {
  READ: '读取',
  WRITE: '写入',
  INVOKE: '调用',
  OBSERVE: '观察',
  EVENTS: '事件',
  DISCOVER: '发现'
}
</script>

<style scoped>
.card-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
h3 {
  flex: 1;
  margin: 0;
  font-size: 15px;
  overflow-wrap: anywhere;
}
.protocol-icon {
  color: var(--el-color-primary);
}
dl {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 6px 12px;
  font-size: 13px;
}
dt,
p {
  color: var(--el-text-color-secondary);
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.operations {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
p {
  margin-bottom: 0;
  font-size: 12px;
  overflow-wrap: anywhere;
}
</style>

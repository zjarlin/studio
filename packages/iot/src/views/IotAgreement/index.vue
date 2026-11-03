<template>
  <section class="agreement-page" v-loading="loading" :aria-busy="loading" aria-label="协议服务">
    <header class="agreement-header">
      <div>
        <h2>协议服务</h2>
        <p> 当前后端可用的协议驱动；在产品或设备的「编辑 → 连接」中选择协议和驱动完成关联。 </p>
      </div>
      <el-button :loading="loading" @click="load">刷新</el-button>
    </header>
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
    <el-empty v-else-if="!loading && !drivers.length" description="当前后端未加载协议驱动" />
    <div v-else class="agreement-grid">
      <ProtocolCard v-for="driver in drivers" :key="driver.driverId" :driver="driver" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import request from '@/config/axios'
import type { DriverDescriptor } from '../iot/assembly/types'
import ProtocolCard from './components/ProtocolCard.vue'

defineOptions({ name: 'IotAgreement' })

const drivers = ref<DriverDescriptor[]>([])
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    const capabilities = await request.get<{ drivers: DriverDescriptor[] }>({
      url: '/iot/device/assembly/capabilities'
    })
    drivers.value = capabilities.drivers
  } catch (cause) {
    drivers.value = []
    error.value =
      cause instanceof Error ? cause.message : String(cause || '协议目录加载失败，请刷新重试')
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.agreement-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.agreement-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
h2 {
  margin: 0;
  font-size: 20px;
  color: var(--el-text-color-primary);
}
p {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.agreement-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
  gap: 16px;
}
</style>

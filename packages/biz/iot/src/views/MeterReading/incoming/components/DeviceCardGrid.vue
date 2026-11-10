<template>
  <div class="wrap-main">
    <el-card class="box-card" v-for="item in list" :key="item.id">
      <template #header>
        <div class="card-header">
          <span>{{ item.productName }}</span>
          <DictTag :type="DICT_TYPE.IOT_DEVICE_ENABLE_STATUS" :value="item.enableStatus" />
        </div>
      </template>
      <div class="card-main">
        <div class="card-img">
          <img :src="monitorIcon" width="75" height="80" alt="" />
        </div>
        <div class="card-item">
          <div><span>设备名称:</span> <span>{{ item.deviceName }}</span></div>
          <div><span>设备编码:</span> <span>{{ item.deviceKey }}</span></div>
          <div><span>设备类型:</span> <span><DeviceCategoryTag :row="item" /></span></div>
          <div><span>状态:</span> <span><DictTag :type="DICT_TYPE.IOT_DEVICE_STATE" :value="item.state" /></span></div>
        </div>
      </div>
      <template #footer>
        <div class="card-footer">
          <el-button size="small" link type="primary" @click="emit('view', item.id)">查看</el-button>
          <el-button size="small" link type="primary" @click="emit('edit', item.id)">编辑</el-button>
          <el-popconfirm title="是否删除本项数据?" @confirm="emit('delete', item)">
            <template #reference>
              <el-button size="small" link type="danger">删除</el-button>
            </template>
          </el-popconfirm>
        </div>
      </template>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { DictTag } from '@ui-kit/components/DictTag'
import { DICT_TYPE } from '@ui-kit/host'
import DeviceCategoryTag from '@iot/components/DeviceCategoryTag/index.vue'
import monitorIcon from '@iot/assets/imgs/monitoring/Group 1142813267.png'

defineProps<{ list: Array<Record<string, any>> }>()
const emit = defineEmits<{
  (e: 'view', id: number | string): void
  (e: 'edit', id: number | string): void
  (e: 'delete', row: Record<string, any>): void
}>()
</script>

<style scoped>
.wrap-main {
  padding: 10px 0px;
  display: grid;
  gap: 10px 15px;
  grid-template-columns: 1fr 1fr 1fr;
  grid-template-rows: 1fr 1fr;
  box-sizing: border-box;
}

.box-card {
  flex: 3;
  box-sizing: border-box;
}

.card-header {
  height: 10px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  box-sizing: border-box;
}

:deep(.el-card__body) {
  padding: 10px;
}

.card-main {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
}

.card-main .card-img {
  flex: 1;
  display: flex;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
}

.card-main .card-item {
  flex: 9;
}

.card-main .card-item div {
  padding: 2px 0;
  font-size: 14px;
  display: flex;
  align-items: center;
  box-sizing: border-box;
}

.card-item div span {
  display: inline-block;
}

.card-item div span:first-child {
  flex: 2.5;
  font-size: 15px;
  text-align: right;
}

.card-item div span:last-child {
  flex: 8;
  text-indent: 10px;
  overflow: hidden;
}

:deep(.el-card__footer) {
  padding: 10px 20px;
}

.card-footer {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
}
</style>

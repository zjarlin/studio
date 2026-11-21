<template>
  <ContentWrap
    v-meta="{ parentName: '维修管理', name: '维修指派详情' }"
  >
    <div class="flex items-center gap-30px">
      <el-button type="primary" @click="router.replace('/Repair/assign/index')">
        <Icon class="mr-5px" icon="fa:mail-reply" /> 返回上一级
      </el-button>
    </div>
  </ContentWrap>
  <ContentWrap>
    <div class="flex justify-between items-center -mb-10px">
      <div>
        <el-divider direction="vertical" style="border: 2px solid #3473fa" /><strong
          >维修详情</strong
        >
      </div>
    </div>
    <el-divider />
    <el-row :gutter="20">
      <el-col :span="22">
        <el-descriptions title="" :column="2">
          <el-descriptions-item label="工单编号:">
            {{ productData.orderNo }}
          </el-descriptions-item>
          <el-descriptions-item label="故障描述:">
            {{ productData.description }}
          </el-descriptions-item>
          <el-descriptions-item label="设备名称:">
            {{ productData.deviceName }}
          </el-descriptions-item>
          <el-descriptions-item label=""> </el-descriptions-item>
          <el-descriptions-item label="维修预计完成时间:">
            {{ formatTime(productData.createTime, 'yyyy-MM-dd HH:mm:ss') }}
          </el-descriptions-item>
          <el-descriptions-item label="设备位置:">
            {{ productData.deviceLocation }}
          </el-descriptions-item>
          <el-descriptions-item label="指派维修人:">
            {{ productData.handlerName }}
          </el-descriptions-item>
          <el-descriptions-item label="故障类型:">
            {{ productData.orderCategory }}
          </el-descriptions-item>
          <el-descriptions-item label="指派维修人联系方式:">
            {{ productData.handlerMobile }}
          </el-descriptions-item>
          <el-descriptions-item label="创建时间:" label-class-name="my-label">
            {{ formatTime(productData.createTime, 'yyyy-MM-dd HH:mm:ss') }}
          </el-descriptions-item>
          <el-descriptions-item label="故障图片:" label-class-name="my-label">
            <el-image style="width: 100px; height: 100px" :src="productData.deviceImage" />
          </el-descriptions-item>
        </el-descriptions>
      </el-col>
    </el-row>
  </ContentWrap>
</template>

<script setup lang="ts">
import { formatTime } from '@ui-kit/utils/format-time'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { WorkOrderService } from '../../../../shared/index.ts'
import { useRouter, useRoute } from 'vue-router'
const router = useRouter()
const route: any = useRoute()
import { ref, onMounted } from 'vue'

const orderService = requireService(WorkOrderService)

let productData: any = ref([])

const getEquipment = async () => {
  productData.value = await orderService.getOrder(Number(route.query.id))
}

onMounted(async () => {
  await getEquipment()
})
</script>

<style scoped lang="scss">
.index {
  width: 100%;
  height: 100%;
  font-size: 15px;
  box-sizing: border-box;
}

.headerText {
  div > span:nth-child(1) {
    font-size: 14px;
    color: #838383;
  }
}

.custom-style {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.custom-style .el-segmented {
  // --el-segmented-item-selected-color: var(--el-text-color-primary);
  // --el-segmented-item-selected-bg-color: #e0e9ff;
  // --el-border-radius-base: 16px;
}

.custom-header ::v-deep(.el-table__header th) {
  background: #f2f2f2;
  color: #333;
}

.el-form {
  margin-bottom: 10px;
}

.el-form-item {
  margin-right: 10px;
  margin-bottom: 5px;
  box-sizing: border-box;
}

/* 让 label 顶部对齐 */
:deep(.my-label) {
  vertical-align: top !important;
  padding-top: 0 !important;
}
</style>

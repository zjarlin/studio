<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <ContentWrap>
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
        <el-form-item label="设备编号" prop="deviceId">
          <el-input v-model="queryParams.deviceId" clearable placeholder="请输入设备编号" @keyup.enter="handleQuery" />
        </el-form-item>
      <el-form-item>
        <el-button @click="handleQuery"><Icon class="mr-5px" icon="ep:search" />查询</el-button>
        <el-button @click="resetQuery"><Icon class="mr-5px" icon="ep:refresh" />重置</el-button>

      </el-form-item>
    </el-form>
  </ContentWrap>

  <ContentWrap>
    <el-table v-loading="loading" :data="rows">

      <el-table-column align="center" label="行号" width="90">
        <template #default="scope">{{ (queryParams.pageNo - 1) * queryParams.pageSize + scope.$index + 1 }}</template>
      </el-table-column>
        <el-table-column label="属性标识" prop="attributeKey" min-width="120" show-overflow-tooltip />
        <el-table-column label="属性值" prop="attributeValue" min-width="120" show-overflow-tooltip />
        <el-table-column label="说明" prop="description" min-width="120" show-overflow-tooltip />
        <el-table-column align="center" :formatter="dateFormatter" label="采集时间" prop="uploadTime" width="180" />
        <el-table-column align="center" fixed="right" label="操作" width="160">
          <template #default="scope">
            <el-button link type="primary" @click="detailRef?.open(scope.row.id)">查看</el-button>
          </template>
        </el-table-column>
    </el-table>
    <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total" @pagination="getList" />
  </ContentWrap>

  <IotDeviceDataDetail ref="detailRef" />
</template>

<script setup lang="ts">
import { dateFormatter } from '@ui-kit/utils/format-time'
import { injectService } from '@zjarlin/cordis-ext/frontend/vue'
import IotDeviceDataDetail from './IotDeviceDataDetail.vue'
import {
  IOT_DEVICE_DATA_SERVICE,
  type IotDeviceDataService,
} from '../../../shared/index.ts'

type IotDeviceDataRow = Awaited<ReturnType<IotDeviceDataService['getIotDeviceDataPage']>>['list'][number]

defineOptions({ name: 'IotDeviceData' })



const loading = ref(false)
const total = ref(0)
const rows = ref<IotDeviceDataRow[]>([])
const queryFormRef = ref()
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  deviceId: ''
})
const service = injectService(IOT_DEVICE_DATA_SERVICE)



const getList = async () => {
  if (!service) return
  loading.value = true
  try {
    const data = await service.getIotDeviceDataPage(queryParams)
    rows.value = data.list
    total.value = Number(data.total)
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {

  queryFormRef.value?.resetFields()

  handleQuery()
}




const detailRef = ref()

onMounted(getList)
</script>

<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <ContentWrap>
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
        <el-form-item label="所属节点" prop="ownerNodeId">
          <el-input v-model="queryParams.ownerNodeId" clearable placeholder="请输入所属节点" @keyup.enter="handleQuery" />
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
        <el-table-column align="center" label="连接配置状态" prop="status" min-width="120">
          <template #default="scope"><dict-tag type="common_status" :value="scope.row.status" /></template>
        </el-table-column>
        <el-table-column label="所属产品或设备节点" prop="ownerNodeId" min-width="120" show-overflow-tooltip />
        <el-table-column label="专有编解码能力（可选）" prop="capabilityKey" min-width="120" show-overflow-tooltip />
        <el-table-column label="能力版本（可选）" prop="capabilityVersion" min-width="120" show-overflow-tooltip />
        <el-table-column align="center" fixed="right" label="操作" width="160">
          <template #default="scope">
            <el-button link type="primary" @click="openDetail(scope.row.id)">查看</el-button>
          </template>
        </el-table-column>
    </el-table>
    <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total" @pagination="getList" />
  </ContentWrap>

  <IotDriverBindingDetail ref="detailRef" />
</template>

<script setup lang="ts">
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { DriverBindingService, type EntityId, type EntityRecord } from '../../../shared/index.ts'
import IotDriverBindingDetail from './IotDriverBindingDetail.vue'

defineOptions({ name: 'IotDriverBinding' })

const bindingService = requireService(DriverBindingService)



const loading = ref(false)
const total = ref(0)
const rows = ref<EntityRecord[]>([])
const queryFormRef = ref()
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  ownerNodeId: ''
})



const getList = async () => {
  loading.value = true
  try {
    const data = await bindingService.getIotDriverBindingPage(queryParams)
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
const openDetail = (id: EntityId) => {
  detailRef.value?.open(id)
}








onMounted(getList)
</script>

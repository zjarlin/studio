<template>
  <ContentWrap>
    <!-- 搜索工作栏 -->
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px" label-width="68px">
     <!--  <el-form-item label="租户" class="!w-240px" prop="" disabled>
        <el-input  placeholder="请输入租户名称" clearable />
      </el-form-item> -->
      <el-form-item label="设备名称" class="!w-240px" prop="deviceName">
        <el-input v-model="queryParams.deviceName" placeholder="请输入设备名称" clearable />
      </el-form-item>
      <el-form-item label="设备编码" class="!w-240px" prop="deviceKey">
        <el-input v-model="queryParams.deviceKey" placeholder="请输入设备编码" clearable />
      </el-form-item>
      <el-form-item label="报警时间" prop="alarmTime">
        <el-date-picker v-model="queryParams.alarmTime"
          :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]" class="!w-240px" end-placeholder="结束日期"
          start-placeholder="开始日期" type="daterange" value-format="YYYY-MM-DD HH:mm:ss" />
        </el-form-item>
      <el-form-item>
        <el-button v-hasPermi="['iot:product-category:query']" @click="handleQuery">
          <Icon class="mr-5px" icon="ep:search" />
          搜索
        </el-button>
        <el-button @click="resetQuery">
          <Icon class="mr-5px" icon="ep:refresh" />
          重置
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <!-- 列表 -->
  <ContentWrap>
    <div>
      <el-button :loading="exportLoading" plain type="success" @click="handleExport">
        <Icon class="mr-5px" icon="ep:download" />
        批量导出
      </el-button>
    </div>

    <el-table v-loading="loading" :data="list" row-key="id">
      <el-table-column type="selection" width="55" />
      <el-table-column prop="deviceName" label="设备名称" />
      <el-table-column prop="deviceKey" label="设备编码" show-overflow-tooltip />
      <el-table-column prop="deviceFamily" label="设备类型">
        <template #default="scope">
          <DeviceCategoryTag :row="scope.row" />
        </template>
      </el-table-column>
      <el-table-column prop="alarmType" label="报警类型" />
      <el-table-column prop="alarmTime" label="报警日期" width="180" show-overflow-tooltip>
        <template #default="scope">
          <div>
            {{ formatTime(scope.row.alarmTime, 'yyyy-MM-dd HH:mm:ss') }}
          </div>
        </template>
      </el-table-column>
      <el-table-column prop="alarmContent" label="报警内容" width="350" show-overflow-tooltip />
    </el-table>
    <!-- 分页 -->
    <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total"
      @pagination="getList" />
  </ContentWrap>
</template>

<script setup lang="ts">
import { formatTime } from '@/utils';
import { DICT_TYPE } from '@/utils/dict';
import DeviceCategoryTag from '@/components/DeviceCategoryTag/index.vue'
import download from '@/utils/download';
import { getPageByFamily,exportFamily } from '@/api/Electricity/warningLog';



const message = useMessage() // 消息弹窗

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list = ref([]) // 列表的数据


const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  deviceName: '',
  deviceKey: '',
  alarmTime: ''
})
const queryFormRef = ref() // 搜索的表单
const exportLoading = ref(false) // 导出的加载中



/** 查询分页列表 */
const getList = async () => {
  loading.value = true
  try {
    const res = await getPageByFamily(queryParams)
    console.log(res);

    list.value = res.list
    total.value = res.total

  } finally {
    loading.value = false
  }
}

/** 搜索按钮操作 */
const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

/** 重置按钮操作 */
const resetQuery = () => {
  queryFormRef.value.resetFields()
  handleQuery()
}

/** 导出按钮操作 */
const handleExport = async () => {
  try {
    // 导出的二次确认
    await message.exportConfirm()
    // 发起导出
    exportLoading.value = true
    const data = await exportFamily(queryParams)
    download.excel(data, '预警数据.xls')
  } catch {
  } finally {
    exportLoading.value = false
  }
}

/** 初始化 */
onMounted(async () => {
  getList()
})

</script>

<style lang="scss" scoped></style>

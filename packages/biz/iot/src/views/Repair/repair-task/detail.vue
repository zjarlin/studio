<template>
  <div
    v-meta="{
      parent: '/Repair',
      parentName: '维修管理',
      name: '维修任务详情',
      hidden: true,
      disabled: true,
      button: false
    }"
    class="repair-detail-page"
  >
    <!-- 页面标题 -->
    <div class="page-header">
      <h2>维修详情</h2>
    </div>

    <RepairInfoCard />

    <RepairHistoryCard
      v-model:current-page="currentPage"
      v-model:page-size="pageSize"
      :table-data="tableData"
      :total="total"
      @edit="openForm"
      @delete="handleDelete"
    />
  </div>

  <Form ref="formRef" />

</template>

<script setup lang="ts">
import Form from './addForm.vue';
import RepairInfoCard from './components/RepairInfoCard.vue'
import RepairHistoryCard from './components/RepairHistoryCard.vue'
import { ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'

// 表格数据
const tableData = ref([
  {
    deviceName: '包装机',
    deviceLocation: '一号车间三号线',
    faultType: '电气故障',
    faultDesc: '设备开机后运行约5分钟突然停机，控制面板报错"电机过载"',
    repairPerson: '孙宇峰',
    repairPhone: '13482683259',
    repairPlan: '1.断电检查线路，重新紧固接头 2.更换磨损传动皮带',
    finishTime: '2026-06-10 03:34:52'
  }
  // ... 更多数据
])

const currentPage = ref(1)
const pageSize = ref(10)
const total = ref(6532)

const handleDelete = (row) => {
  ElMessageBox.confirm('确认删除该维修记录？', '提示', {
    confirmButtonText: '确认',
    cancelButtonText: '取消',
    type: 'warning'
  }).then(() => {
    ElMessage.success('删除成功')
    // 调用删除接口
  }).catch(() => { })
}

/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, id?: any) => {
  formRef.value.open(type, id)
}
</script>

<style scoped>
.repair-detail-page {
  padding: 20px;
  background-color: #f5f7fa;
  min-height: 100vh;
}
.page-header {
  margin-bottom: 20px;
}
.page-header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: #303133;
}
</style>

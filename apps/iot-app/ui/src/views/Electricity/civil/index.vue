<template>
  <div class="index">
    <ContentWrap>
      <!-- 搜索工作栏 -->
      <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px" label-width="68px">
        <!-- 设备名称 -->
        <el-form-item label="设备名称" class="!w-240px" prop="deviceName">
          <el-input v-model="queryParams.deviceName" placeholder="请输入设备名称" clearable />
        </el-form-item>
        <el-form-item label="设备编码" class="!w-240px" prop="deviceKey">
          <el-input v-model="queryParams.deviceKey" placeholder="请输入设备编码" clearable />
        </el-form-item>
        <!-- <el-form-item label="合闸状态" class="!w-240px" prop="deviceStatus">
          <el-select v-model="queryParams.deviceStatus" clearable placeholder="请选择合闸状态">
            <el-option label="合闸" :value="1" />
            <el-option label="分闸" :value="0" />
          </el-select>
        </el-form-item> -->
        <el-form-item label="启用状态" class="!w-240px" prop="enableStatus">
          <el-select v-model="queryParams.enableStatus" clearable placeholder="请选择启用状态">
            <el-option v-for="dict in getIntDictOptions(DICT_TYPE.IOT_DEVICE_ENABLE_STATUS)" :key="dict.value"
              :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <!-- <el-form-item label="所属产品" class="!w-240px">
          <el-select v-model="queryParams.productId" clearable placeholder="请选择产品">
            <el-option v-for="dict in productData.list" :key="dict.id" :label="dict.name" :value="dict.id" />
          </el-select>
        </el-form-item> -->
        <el-form-item label="激活时间" prop="activeTime">
          <el-date-picker v-model="queryParams.activeTime"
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
        <el-button v-hasPermi="['iot:product-category:create']" plain type="primary" @click="openForm('新增')">
          <Icon class="mr-5px" icon="ep:plus" />
          新增电表设备
        </el-button>
        <el-popover placement="bottom" :width="250" trigger="click" disabled>
          <el-form :model="sendCommandForm" label-width="auto" style="max-width: 250px">
            <el-form-item label="用户密码" prop="password" :rules="[
              { required: true, message: '请输入密码' },
            ]">
              <el-input v-model="sendCommandForm.password" type="password" show-password placeholder="请输入用户密码" />
            </el-form-item>
          </el-form>
          <el-button size="small" type="primary" @click="sendIn('open')">
            确认
          </el-button>
          <template #reference>
            <el-button plain type="primary">
              <Icon class="mr-5px" icon="fa:arrows-h" />
              <!-- <el-icon :size="20" class="mr-5px">
                <img src="@/assets/imgs/add-1.png" width="16px" height="16px" alt="">
              </el-icon> -->
              强制合闸
            </el-button>
          </template>
        </el-popover>

        <el-popover placement="bottom" :width="250" trigger="click" disabled>
          <el-form :model="sendCommandForm" label-width="auto" style="max-width: 250px">
            <el-form-item label="用户密码">
              <el-input v-model="sendCommandForm.password" type="password" show-password placeholder="请输入用户密码" />
            </el-form-item>
          </el-form>
          <el-button size="small" type="primary" @click="sendIn('close')">
            确认
          </el-button>
          <template #reference>
            <el-button plain type="primary">
              <Icon class="mr-5px" icon="fa:arrows-v" />
              强制分闸
            </el-button>
          </template>
        </el-popover>
        <!-- <el-button v-hasPermi="['iot:product-category:export']" :loading="exportLoading" plain type="success"
          @click="handleExport">
          <Icon class="mr-5px" icon="ep:download" />
          导出
        </el-button>
        <el-button v-hasPermi="['iot:product-category:delete']" :disabled="checkedIds.length === 0" plain type="danger"
          @click="handleDeleteBatch">
          <Icon class="mr-5px" icon="ep:delete" />
          批量删除
        </el-button> -->
      </div>

      <el-table v-loading="loading" :data="list" row-key="id" @selection-change="handleRowCheckboxChange">
        <el-table-column type="selection" width="55" />
        <el-table-column prop="productName" label="产品名称" />
        <el-table-column prop="deviceName" label="设备名称" />
        <el-table-column prop="deviceKey" label="设备编码" show-overflow-tooltip />
        <el-table-column prop="deviceEnergy" label="累计用电量(kw·h)" />
        <el-table-column label="合闸状态" prop="deviceStatus">
          <template #default="scope">
            <span v-if="scope.row.deviceStatus == 0">合闸</span>
            <span v-if="scope.row.deviceStatus == 1">分闸</span>
          </template>
        </el-table-column>
        <el-table-column prop="deviceFamily" label="设备类型">
          <template #default="scope">
            <DeviceCategoryTag :row="scope.row" />
          </template>
        </el-table-column>
        <el-table-column prop="enableStatus" label="启用状态">
          <template #default="scope">
            <dict-tag :type="DICT_TYPE.IOT_DEVICE_ENABLE_STATUS" :value="scope.row.enableStatus" />
          </template>
        </el-table-column>
        <el-table-column prop="state" label="设备状态">
          <template #default="scope">
            <dict-tag :type="DICT_TYPE.IOT_DEVICE_STATE" :value="scope.row.state" />
          </template>
        </el-table-column>
        <el-table-column prop="activeTime" label="激活时间" width="180" show-overflow-tooltip>
          <template #default="scope">
            <div>
              {{ formatTime(scope.row.activeTime, 'yyyy-MM-dd HH:mm:ss') }}
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="onlineTime" label="上线时间" width="180" show-overflow-tooltip>
          <template #default="scope">
            <div>
              {{ formatTime(scope.row.onlineTime, 'yyyy-MM-dd HH:mm:ss') }}
            </div>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="220">
          <template #default="scope">
            <el-button size="small" link type="primary"
              @click="$router.push(`/Electricity/civil/details?id=${scope.row.id}`)">
              查看
            </el-button>
            <el-button size="small" link type="primary" @click="openForm('修改', scope.row)">
              编辑
            </el-button>
            <el-popover placement="bottom" title="" :width="250" trigger="click"
              v-if="scope.row.deviceStatus == 1 || scope.row.deviceStatus == 0">
              <el-form :model="sendCommandForm" label-width="auto" style="max-width: 250px">
                <el-form-item label="用户密码">
                  <el-input v-model="sendCommandForm.password" type="password" show-password placeholder="请输入用户密码" />
                </el-form-item>
              </el-form>
              <el-button size="small" type="primary"
                @click="sendIn(scope.row.deviceStatus == 0 ? 'close' : 'open', scope.row.id)">
                确认
              </el-button>
              <template #reference>
                <el-button size="small" link type="warning" @click="ElNotification({
                  title: '将已选中的电表强制分闸？',
                  message: '请确认现场条件是否支持合闸操作，以免造成人员伤害与财产损失!',
                  type: 'warning',
                  offset: 0,
                })">
                  {{ scope.row.deviceStatus == 1 ? '强制合闸' : '强制分闸' }}
                </el-button>
              </template>
            </el-popover>
            <el-popconfirm title="是否删除本项数据?" @confirm="handleDelete(scope.row.id)">
              <template #reference>
                <el-button size="small" link type="danger">
                  删除
                </el-button>
              </template>
            </el-popconfirm>
          </template>
        </el-table-column>
      </el-table>
      <!-- 分页 -->
      <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total"
        @pagination="getList" />
    </ContentWrap>
  </div>
  <DrawerForm ref="formRef" :productData="productData.list" @success="getList" />
</template>

<script setup lang="ts">
import { Edit } from '@element-plus/icons-vue'
import { ElNotification } from 'element-plus';
import { formatTime } from '@/utils';
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict';
import DeviceCategoryTag from '@/components/DeviceCategoryTag/index.vue'
import download from '@/utils/download';
import DrawerForm from './drawerForm.vue';
import * as equipmentApi from '@/api/equipment/equipmentx/index';
import { getProductPage } from '@/api/equipment/product';
import { getDeviceSendCommand } from '@/api/equipment/equipmentx/deviceData';
import { useFixedDeviceCategory } from '@/hooks/iot/useFixedDeviceCategory'



const message = useMessage() // 消息弹窗

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list = ref([]) // 列表的数据
let productData: any = ref([]) // 产品分类数据
const { applyCategoryFilter } = useFixedDeviceCategory('electricMeter', '电表')


const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  categoryId: '',
  deviceName: '',
  deviceKey: '',
  // deviceStatus: '', // 暂时用不了
  enableStatus: '',
  productId: '',
  activeTime: ''
})
const queryFormRef = ref() // 搜索的表单
const exportLoading = ref(false) // 导出的加载中



/** 查询产品分类列表 */
const getList = async () => {
  loading.value = true
  try {
    await applyCategoryFilter(queryParams)
    const res = await equipmentApi.getEquipmentPage(queryParams)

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

/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, row?: any) => {
  formRef.value.open(type, row)
}


/** 删除按钮操作 */
const handleDelete = async (id: number) => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起删除
    await equipmentApi.deleteEquipment(id)
    message.success('删除成功')
    // 刷新列表
    await getList()
  } catch { }
}

/** 批量删除按钮操作 */
const checkedIds = ref<number[]>([])
const handleRowCheckboxChange = (rows: any[]) => {
  checkedIds.value = rows.map((row) => row.id)
}

const handleDeleteBatch = async () => {
  try {
    // 删除的二次确认
    await message.delConfirm()
    // 发起批量删除
    await equipmentApi.deleteEquipmentList(checkedIds.value)
    message.success('批量删除成功')
    // 刷新列表
    await getList()
  } catch { }
}


// 发送指令-分合闸
let sendCommandForm = reactive({
  deviceId: '',
  serviceKey: '',
  password: ''
})
const sendIn = async (status?: any, id?: any) => {

  // message.warning('谨慎使用，请勿操作！')
  // return

  if (status == 'open') {
    sendCommandForm.serviceKey = 'open'
  } else {
    sendCommandForm.serviceKey = 'close'
  }
  sendCommandForm.deviceId = id
  try {
    const res = await getDeviceSendCommand(sendCommandForm)
    console.log(res);
    if (res.code == 0) {
      message.success('下发成功')
      sendCommandForm = {
        deviceId: '',
        serviceKey: '',
        password: ''
      }
    } else {
      message.error(res.msg)
    }
    // 刷新列表
    await getList()
  } catch { }
}

/** 导出按钮操作 */
const handleExport = async () => {
  try {
    // 导出的二次确认
    await message.exportConfirm()
    // 发起导出
    exportLoading.value = true
    const data = await equipmentApi.exportEquipment(queryParams)
    download.excel(data, '角色数据.xls')
  } catch {
  } finally {
    exportLoading.value = false
  }
}

/** 初始化 */
onMounted(async () => {
  getList()
  productData.value = await getProductPage({ pageNo: 1, pageSize: 30 })
})

</script>

<style lang="scss" scoped></style>

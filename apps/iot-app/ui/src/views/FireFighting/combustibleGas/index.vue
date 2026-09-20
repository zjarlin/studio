<template>

  <el-row :gutter="20">
    <!-- 左侧部门树 -->
    <el-col :span="4" :xs="24">
      <ContentWrap class="h-1/1">
        <el-card class="box-card">
          <template #header>
            <div class="card-header">
              <span>{{ userInfo?.username || '用户名' }}</span>
              <el-popover v-if="hasTenantVisitPermission" placement="bottom" :disabled="!hasTenantVisitPermission" :width="205" trigger="click">
                <template #reference>
                  <el-button type="primary" text>切换</el-button>
                </template>
                <TenantVisit v-if="hasTenantVisitPermission"/>
              </el-popover>
            </div>
          </template>
          <div class="user-main">
            <el-avatar :size="100"
              :src="userInfo.avatar || 'https://cube.elemecdn.com/3/7c/3ea6beec64369c2642b92c6726f1epng.png'" />
            <div>{{ userInfo?.username || '用户名' }}({{ userInfo.mobile }})</div>
            <div>{{ userInfo.nickname }}</div>
          </div>
          <template #footer>
            <div class="user-footer">
              <!-- <el-badge class="item" type="primary" :value="1">正常</el-badge>
              <el-badge class="item" type="info" :value="1">离线</el-badge>
              <el-badge class="item" type="warning" :value="1">故障</el-badge>
              <el-badge class="item" :value="1">报警</el-badge> -->

              <div class="badge-item" v-for="(item, index) in badgeLiist" :key="index">
                <div class="circle"></div>
                <div class="text">
                  <div>{{ item.name }}</div>
                  <div>{{ item.value }}个</div>
                </div>
              </div>
            </div>
          </template>
        </el-card>
      </ContentWrap>
    </el-col>
    <el-col :span="20" :xs="24">
      <!-- 搜索 -->
      <ContentWrap>
        <div
          style="display: flex;justify-content: space-between;align-items: center;box-sizing: border-box;width: 100%;">
          <div style="width: 350px;display: flex;justify-content: space-around;">
            <el-badge class="item" type="primary" :value="badgeLiist[0].value"><el-button>在线</el-button></el-badge>
            <el-badge class="item" type="info" :value="badgeLiist[1].value"><el-button>离线</el-button></el-badge>
            <el-badge class="item" type="warning" :value="badgeLiist[2].value"><el-button>故障</el-button></el-badge>
            <el-badge class="item" :value="badgeLiist[3].value"><el-button>未激活</el-button></el-badge>
          </div>
          <el-form class="-mb-15px" :model="queryParams" ref="queryFormRef" :inline="true" label-width="68px">
            <el-form-item prop="productName">
              <el-input v-model="queryParams.deviceName" placeholder="设备名称" :prefix-icon="Search" clearable
                @change="getList()" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :icon="CirclePlus" @click="openForm('新增')">新增设备</el-button>
              <el-button type="primary" :icon="Expand" @click="wartToggle(true)">表格模式</el-button>
              <el-button type="primary" :icon="Grid" @click="wartToggle(false)">阵列模式</el-button>
            </el-form-item>
          </el-form>
        </div>
      </ContentWrap>

      <!-- 表格 -->
      <ContentWrap>
        <div class="table-main" v-if="model">
          <el-table :data="list" row-key="id" style="width: 100%">
            <el-table-column prop="productName" label="产品名称" />
            <el-table-column prop="deviceName" label="设备名称" />
            <el-table-column prop="deviceKey" label="设备编码" show-overflow-tooltip />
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
            <el-table-column prop="state" label="状态">
              <template #default="scope">
                <dict-tag :type="DICT_TYPE.IOT_DEVICE_STATE" :value="scope.row.state" />
              </template>
            </el-table-column>
            <el-table-column label="操作" width="150">
              <template #default="scope">
                <el-button size="small" link type="primary" @click="openForm('详情', scope.row.id)">
                  查看
                </el-button>
                <el-button size="small" link type="primary" @click="openForm('修改', scope.row.id)">
                  编辑
                </el-button>
                <el-popconfirm title="是否删除本项数据?" @confirm="handleDelete(scope.row)">
                  <template #reference>
                    <el-button size="small" link type="danger">
                      删除
                    </el-button>
                  </template>
                </el-popconfirm>
              </template>
            </el-table-column>
          </el-table>
        </div>
        <div class="wrap-main" v-if="!model">
          <el-card class="box-card" v-for="item in list" :key="item.id">
            <template #header>
              <div class="card-header">
                <span>{{ item.productName }}</span>
                <dict-tag :type="DICT_TYPE.IOT_DEVICE_ENABLE_STATUS" :value="item.enableStatus" />
              </div>
            </template>
            <div class="card-main">
              <div class="card-img">
                <img src="@/assets/imgs/monitoring/Group 1142813267.png" width="75" height="80" alt="" />
              </div>
              <div class="card-item">
                <div><span>设备名称:</span> <span>{{ item.deviceName }}</span></div>
                <div><span>设备编码:</span> <span>{{ item.deviceKey }}</span></div>
                <div><span>设备类型:</span> <span><DeviceCategoryTag :row="item" /></span>
                </div>
                <div><span>状态:</span> <span><dict-tag :type="DICT_TYPE.IOT_DEVICE_STATE" :value="item.state" /></span>
                </div>
              </div>
            </div>
            <template #footer>
              <div class="card-footer">
                <el-button size="small" link type="primary" @click="openForm('详情', item.id)">
                  查看
                </el-button>
                <el-button size="small" link type="primary" @click="openForm('修改', item.id)">
                  编辑
                </el-button>
                <el-popconfirm title="是否删除本项数据?" @confirm="handleDelete(item)">
                  <template #reference>
                    <el-button size="small" link type="danger">
                      删除
                    </el-button>
                  </template>
                </el-popconfirm>
              </div>
            </template>
          </el-card>
        </div>
        <Pagination :total="total" v-model:page="queryParams.pageNo" v-model:limit="queryParams.pageSize"
          @pagination="getList" />
      </ContentWrap>
    </el-col>
  </el-row>



  <!-- 表单弹窗：添加/修改 -->
  <DialogForm ref="formRef" @success="getList" />
</template>

<script setup lang="ts">
// 租户切换权限
const hasTenantVisitPermission = computed(
  () => import.meta.env.VITE_APP_TENANT_ENABLE === 'true' && checkPermi(['system:tenant:visit'])
)
import { checkPermi } from '@/utils/permission'
import TenantVisit from '@/layout/components/TenantVisit/index.vue'


import { ref } from "vue";
import { Search, Grid, Expand, CirclePlus } from '@element-plus/icons-vue';
import * as equipmentApi from '@/api/equipment/equipmentx/index';
import { getUserProfile, ProfileVO } from '@/api/system/user/profile'

import DialogForm from './dialogForm.vue';
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import DeviceCategoryTag from '@/components/DeviceCategoryTag/index.vue'
import { useFixedDeviceCategory } from '@/hooks/iot/useFixedDeviceCategory'


// 获取用户信息
const userInfo = ref({} as ProfileVO)
const getUserInfo = async () => {
  const users = await getUserProfile()
  userInfo.value = users

}


/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, id?: number) => {

  formRef.value.open(type, id)
}

/** 删除按钮操作 */
const handleDelete = async (row: any) => {
  await equipmentApi.deleteEquipment(row.id)
  // 刷新列表
  await getList()
}

/** 查询角色列表 */
const { applyCategoryFilter } = useFixedDeviceCategory('combustible', '可燃')
const queryParams = reactive({
  pageNo: 1,
  pageSize: 15,
  deviceName: '',
  categoryId: ''
})
const loading = ref(true) // 列表的加载中
const getList = async () => {
  loading.value = true;
  try {
    await applyCategoryFilter(queryParams)
    const data = await equipmentApi.getEquipmentPage(queryParams)
    list.value = data.list
    total.value = data.total
  } finally {
    loading.value = false
  }
}



const badgeLiist = reactive([
  { name: "在线", value: 1 },
  { name: "离线", value: 2 },
  { name: "故障", value: 3 },
  { name: "未激活", value: 3 },
])
const getStatusCount = async () => {
  const res = await equipmentApi.getStatusCount(await applyCategoryFilter({}))

  badgeLiist[0].value = res.state1
  badgeLiist[1].value = res.state2
  badgeLiist[2].value = res.state3
  badgeLiist[3].value = res.state0
}


let model = ref(true);
let total = ref(0);

let list: any = ref([])

const wartToggle = (value: any) => {
  if (value) {
    queryParams.pageSize = 15
  } else {
    queryParams.pageSize = 9
  }
  model.value = value
  getList();
}

onMounted(() => {
  wartToggle(true)
  getUserInfo()
  getStatusCount()
})







</script>


<!-- 墨-重构阵列样式 -->
<style scoped>
/* 用户列表 */
.user-main {
  padding: 10px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  box-sizing: border-box;
}

.user-main div {
  padding-bottom: 5px;
}

.user-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
}

.badge-item {
  width: 50%;
  text-align: center;
  padding: 10px;
  display: flex;
  /* justify-content: center; */
  align-items: center;
  font-size: 14px;
}

.badge-item:nth-child(1) .circle {
  background: #00d1ff;
}

.badge-item:nth-child(2) .circle {
  background: #9d9d9d;
}

.badge-item:nth-child(3) .circle {
  background: #dfb111;
}

.badge-item:nth-child(4) .circle {
  background: #e83333;
}

.circle {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.text {
  margin-left: 10px;
}



/* 列表样式 */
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


::v-deep(.el-card__body) {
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


::v-deep(.el-card__footer) {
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

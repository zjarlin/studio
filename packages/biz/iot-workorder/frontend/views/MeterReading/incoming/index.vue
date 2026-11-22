<template>
  <!--
    「抄表管理 / 数据入库」入口已退役（2026-11-13，用户要求从侧栏彻底去掉）。

    退役开关写在包根 pages.config.json（studio/packages/biz/iot-workorder/pages.config.json
    的 `MeterReading/incoming/index`），不在 v-meta 里 —— v-meta 只留 parentName + name。
    hidden + disabled + button: false 三个必须一起写，少一个超管登录时的
    POST /system/menu/metadata/sync 就会把它按声明默认值翻回可见：
      * `hidden: true`   → visible=false，侧栏不渲染这一项；
      * `disabled: true` → status=0，登录接口下发的菜单树里没有它，直链不再解析路由；
      * `button: false`  → 不再自动采集下面那些 el-button，否则 11 条按钮权限行会在下次同步时被重新声明回来。
    只写 hidden 会留下「侧栏看不见、直链还能进」的半退役页面；
    整条 v-meta 删掉更糟：这个文件就不再有页面声明，`parentName` 是这一页挂在哪个目录下的事实源，
    删了「抄表管理」会变成无人声明，目录行、迁移断言与页面清单各说一套。

    补丁落库后还要靠迁移把停用状态钉进 system_menu_metadata.overrides
    （见 backend/src/main/resources/db/migration/V20261113_150000__retire_meter_reading_menu.sql）：
    这条声明的默认值只是「初始值」，人工覆盖才是同步时压得住结论的那一层。

    页面文件与 pages.ts 的注册都不动：组件仍在产物里。恢复本页时把上面那三项从包根
    pages.config.json 的 `MeterReading/incoming/index` 里删掉，再按那份迁移的注释把库改回来即可。
    「抄表管理」目录的 URL 归宿主 ui/pages.config.json 的 directories（抄表管理 → /MeterReading），
    不归本页，所以这里没有 path / parent 可删。
  -->
  <el-row
    v-meta="{ parentName: '抄表管理', name: '数据入库' }"
    :gutter="20"
  >
    <el-col :span="4" :xs="24">
      <UserInfoPanel
        :user-info="userInfo"
        :badges="badgeLiist"
        :can-switch-tenant="hasTenantVisitPermission"
      />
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
          <el-table :data="list" row-key="id" >
            <el-table-column prop="productName" label="产品名称" />
            <el-table-column prop="deviceName" label="设备名称" />
            <el-table-column prop="deviceKey" label="设备编码" show-overflow-tooltip />
            <el-table-column prop="deviceFamily" label="设备类型">
              <template #default="scope">
                <DeviceCategoryTag :row="scope.row" />
              </template>
            </el-table-column>
            <el-table-column prop="deviceStatus" label="合闸状态">
              <template #default="scope">
                <div>{{ scope.row.deviceStatus == 0 ? '分闸' : '合闸' }}</div>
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
            <el-table-column prop="activeTime" label="激活时间">
              <template #default="scope">
                <div>
                  {{ formatTime(scope.row.activeTime, 'yyyy-MM-dd HH:mm:ss') }}
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="onlineTime" label="上线时间">
              <template #default="scope">
                <div>
                  {{ formatTime(scope.row.onlineTime, 'yyyy-MM-dd HH:mm:ss') }}
                </div>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="220">
              <template #default="scope">
                <el-button size="small" link type="primary"
                  @click="$router.push(`/MeterReading/incoming/details?id=${scope.row.id}`)">
                  查看
                </el-button>
                <el-button size="small" link type="primary" @click="openForm('修改', scope.row.id)">
                  编辑
                </el-button>
                <el-popover placement="bottom" title="" :width="250" trigger="click">
                  <el-form :model="sendCommandForm" label-width="auto" style="max-width: 250px">
                    <el-form-item label="用户密码">
                      <el-input v-model="sendCommandForm.password" type="password" show-password
                        placeholder="请输入用户密码" />
                    </el-form-item>
                  </el-form>
                  <el-button size="small" type="primary"
                    @click="sendIn(scope.row.deviceStatus == 0 ? 'close' : 'open', scope.row.id)">
                    确认
                  </el-button>
                  <template #reference>
                    <el-button size="small" link type="warning" @click="ElNotification({
                      title: '将已选中的电柜强制分闸？',
                      message: '请确认现场条件是否支持分合闸操作，以免造成人员伤害与财产损失!',
                      type: 'warning',
                      offset: 0,
                    })">
                      {{ scope.row.deviceStatus == 0 ? '强制合闸' : '强制分闸' }}
                    </el-button>
                  </template>
                </el-popover>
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
        <DeviceCardGrid
          v-if="!model"
          :list="list"
          @view="goDetail"
          @edit="(id) => openForm('修改', id)"
          @delete="handleDelete"
        />
        <Pagination :total="total" v-model:page="queryParams.pageNo" v-model:limit="queryParams.pageSize"
          @pagination="getList" />
      </ContentWrap>
    </el-col>
  </el-row>

  <!-- 表单弹窗：添加/修改 -->
  <DrawerForm ref="formRef" @success="getList" />
</template>

<script setup lang="ts">
import { inject } from 'vue'

// 租户切换权限
const hasTenantVisitPermission = computed(
  () => import.meta.env.VITE_APP_TENANT_ENABLE === 'true' && checkPermi(['system:tenant:visit'])
)
import { checkPermi } from '@ui-kit/host'


import { ElNotification } from 'element-plus';
import { formatTime } from '@ui-kit/utils/format-time'
import { ref } from "vue";
import { useRouter } from 'vue-router'
import { Search, Grid, Expand, CirclePlus } from '@element-plus/icons-vue';
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { DeviceDataService, EquipmentService } from '../../../../shared/index.ts'
import type { ProfileVO } from '@ui-kit/system-services/system/user/profile'

import DrawerForm from './drawerForm.vue'
import UserInfoPanel from './components/UserInfoPanel.vue'
import DeviceCardGrid from './components/DeviceCardGrid.vue';
import { DICT_TYPE, getIntDictOptions } from '@ui-kit/host'
import DeviceCategoryTag from './components/DeviceCategoryTag.vue'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { useFixedDeviceCategory } from './device-category/useFixedDeviceCategory'

const equipmentService = requireService(EquipmentService)
const deviceDataService = requireService(DeviceDataService)
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { profile } = resolveSystemServices(inject)


const message = useMessage()


// 获取用户信息
const userInfo = ref({} as ProfileVO)
const getUserInfo = async () => {
  const users = await profile.getUserProfile()
  userInfo.value = users

}



/** 查看详情 */
const router = useRouter()
const goDetail = (id: number | string) => {
  router.push(`/MeterReading/incoming/details?id=${id}`)
}

/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, id?: number) => {

  formRef.value.open(type, id)
}


/** 发送指令-分合闸 */
let sendCommandForm = reactive({
  deviceId: '',
  serviceKey: '',
  password: ''
})
const sendIn = async (status?: any, id?: any) => {
  if (status == 'open') {
    sendCommandForm.serviceKey = id + '_close'
  } else {
    sendCommandForm.serviceKey = id + '_open'
  }
  sendCommandForm.deviceId = id
  try {
    const res = await deviceDataService.getDeviceSendCommand(sendCommandForm)
    console.log(res);
    if (res.code == 0) {
      message.success('下发成功')
      sendCommandForm = {
        deviceId: '',
        serviceKey: '',
        password: ''
      }
    } else {
      message.error(res.msg || '指令下发失败')
    }
    // 刷新列表
    await getList()
  } catch { }
}



/** 删除按钮操作 */
const handleDelete = async (row: any) => {
  await equipmentService.deleteEquipment(row.id)
  // 刷新列表
  await getList()
}

/** 查询角色列表 */
const { applyCategoryFilter } = useFixedDeviceCategory('cabinet', '配电柜')
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  deviceName: '',
  categoryId: ''
})
const loading = ref(true) // 列表的加载中
const getList = async () => {
  loading.value = true;
  try {
    await applyCategoryFilter(queryParams)
    const data = await equipmentService.getEquipmentPage(queryParams)
    list.value = data.list
    total.value = data.total
  } finally {
    loading.value = false
  }
}



const badgeLiist = reactive([
  { name: "在线", value: 0 },
  { name: "离线", value: 0 },
  { name: "故障", value: 0 },
  { name: "未激活", value: 0 },
])
const getStatusCount = async () => {
  const res = await equipmentService.getStatusCount(await applyCategoryFilter({}))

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
    queryParams.pageSize = 10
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

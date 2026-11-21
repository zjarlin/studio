<template>
  <Dialog v-model="dialogVisible" title="选择巡检点" width="30%">
    <el-checkbox-group v-model="checkedList">
      <el-checkbox v-for="item in lineList" :key="item.id" :label="item.id">
        {{ item.pointName }}
      </el-checkbox>
    </el-checkbox-group>
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { PatrolPointService, PatrolRouteService, type EntityId } from '../../../../shared/index.ts'

const routeService = requireService(PatrolRouteService)
const pointService = requireService(PatrolPointService)

defineOptions({ name: 'SystemNoticeForm' })

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const dialogVisible = ref(false) // 弹窗的是否展示
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const lineList: any = ref([])
const checkedList = ref<EntityId[]>([])
let lineId = 0;

/** 打开弹窗 */
const open = async (type: string, id: number) => {
  lineId = id;
  dialogVisible.value = true
  formType.value = type
  checkedList.value = [];
  // 修改时，设置数据
  formLoading.value = true
  try {
    const res = await routeService.getPoints(id)
    checkedList.value = res
      .map((item) => item.id)
      .filter((id): id is Exclude<EntityId, undefined> => id !== undefined && id !== null)
    console.log('111', checkedList.value)
  } finally {
    formLoading.value = false
  }
}
defineExpose({ open }) // 提供 open 方法，用于打开弹窗

/** 提交表单 */
const emit = defineEmits(['success']) // 定义 success 事件，用于操作成功后的回调
const submitForm = async () => {
  // 提交请求
  formLoading.value = true
  try {
    const formData = {
      routeId: lineId,
      pointIds: checkedList.value
    }
    await routeService.updatePoints(formData)
    message.success(t('common.updateSuccess'))

    dialogVisible.value = false
    // 发送操作成功的事件
    emit('success')
  } finally {
    formLoading.value = false
  }
}

// 开局获取所有点位
async function getAllPoints() {
  const res = await pointService.getPointAll()
  console.log('dot', res)
  lineList.value = res;
}

onMounted(() => {
  getAllPoints()
})

</script>

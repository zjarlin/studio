<template>
  <Dialog v-model="visible" title="新增保养" width="620px">
    <el-form ref="formRef" v-loading="loading" :model="form" :rules="rules" label-width="130px">
      <el-form-item label="保养计划" prop="maintenancePlanId">
        <el-select
          v-model="form.maintenancePlanId"
          filterable
          placeholder="请选择保养计划"
          :disabled="!!source"
          @change="selectPlan"
        >
          <el-option
            v-if="source?.maintenancePlanId"
            :label="source.planName || '当前保养计划'"
            :value="source.maintenancePlanId"
          />
          <el-option
            v-for="plan in plans"
            :key="plan.id"
            :label="
              [plan.device?.name, plan.maintenanceType].filter(Boolean).join(' · ') || plan.id
            "
            :value="plan.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="保养人" prop="handlerName"
        ><el-input v-model="form.handlerName"
      /></el-form-item>
      <el-form-item label="联系方式" prop="handlerMobile"
        ><el-input v-model="form.handlerMobile"
      /></el-form-item>
      <el-form-item label="预计完成时间" prop="plannedTime">
        <el-date-picker
          v-model="form.plannedTime"
          type="datetime"
          value-format="YYYY-MM-DD HH:mm:ss"
          placeholder="请选择时间"
        />
      </el-form-item>
      <el-form-item label="逾期时间" prop="overdueTime">
        <el-date-picker
          v-model="form.overdueTime"
          type="datetime"
          value-format="YYYY-MM-DD HH:mm:ss"
          placeholder="请选择时间"
        />
      </el-form-item>
      <el-form-item label="保养项目" prop="checklist"
        ><el-input v-model="checklist" type="textarea" :rows="3" placeholder="每行填写一个保养项目"
      /></el-form-item>
      <el-form-item label="工具与配件" prop="tools"
        ><el-input v-model="form.tools" type="textarea"
      /></el-form-item>
      <el-form-item label="保养标准" prop="standard"
        ><el-input v-model="form.standard" type="textarea"
      /></el-form-item>
      <el-form-item label="注意事项" prop="notice"
        ><el-input v-model="form.notice" type="textarea"
      /></el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" :disabled="loading" @click="submit"
        >确定</el-button
      >
    </template>
  </Dialog>
</template>
<script setup lang="ts">
import { nextTick, reactive, ref } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  MaintenanceTaskService,
  type CreateMaintenanceTask,
  type MaintenancePlan,
  type MaintenanceTask
} from '../../../../shared/index.ts'

const taskService = requireService(MaintenanceTaskService)

const message = useMessage()
const visible = ref(false)
const loading = ref(false)
const saving = ref(false)
const source = ref<MaintenanceTask>()
const plans = ref<MaintenancePlan[]>([])
const checklist = ref('')
const formRef = ref<FormInstance>()
const emptyForm = (): CreateMaintenanceTask => ({
  maintenancePlanId: '',
  handlerName: '',
  handlerMobile: '',
  plannedTime: '',
  overdueTime: '',
  itemChecklist: [],
  tools: '',
  standard: '',
  notice: ''
})
const form = reactive(emptyForm())
const rules: FormRules = Object.fromEntries(
  [
    ['maintenancePlanId', '保养计划'],
    ['handlerName', '保养人'],
    ['handlerMobile', '联系方式'],
    ['plannedTime', '预计完成时间'],
    ['overdueTime', '逾期时间'],
    ['tools', '工具与配件'],
    ['standard', '保养标准'],
    ['notice', '注意事项']
  ].map(([key, label]) => [key, [{ required: true, message: `请填写${label}`, trigger: 'blur' }]])
)
rules.checklist = [{
  validator: (_rule, _value, callback) => {
    if (!checklist.value.trim()) callback(new Error('请填写至少一个保养项目'))
    else callback()
  },
  trigger: 'blur'
}]
const emit = defineEmits<{ success: [id: string] }>()
const selectPlan = (id: string) => {
  const plan = plans.value.find((item) => item.id === id)
  if (!plan) return
  form.handlerName = plan.handlerName || ''
  form.handlerMobile = plan.handlerMobile || ''
  form.tools = plan.tools || ''
  form.standard = plan.standard || ''
  form.notice = plan.notice || ''
  checklist.value = plan.itemChecklist?.join('\n') || ''
}
const open = async (task?: MaintenanceTask) => {
  source.value = task
  Object.assign(form, emptyForm())
  checklist.value = ''
  plans.value = []
  visible.value = true
  await nextTick()
  formRef.value?.clearValidate()
  if (task) {
    form.maintenancePlanId = task.maintenancePlanId || ''
    form.handlerName = task.handlerName || ''
    form.handlerMobile = task.handlerMobile || ''
    form.tools = task.tools || ''
    form.standard = task.standard || ''
    form.notice = task.notice || ''
    checklist.value = task.itemChecklist.join('\n')
    return
  }
  loading.value = true
  try {
    plans.value = await taskService.getPlans()
  } finally {
    loading.value = false
  }
}
const submit = async () => {
  if (saving.value || loading.value) return
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  if (form.overdueTime < form.plannedTime) {
    message.warning('逾期时间不能早于预计完成时间')
    return
  }
  const items = checklist.value
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean)
  if (!items.length) {
    message.warning('请填写至少一个保养项目')
    return
  }
  saving.value = true
  try {
    const task = await taskService.createTask({ ...form, itemChecklist: items })
    message.success('新增保养成功')
    visible.value = false
    emit('success', String(task.id))
  } finally {
    saving.value = false
  }
}
defineExpose({ open })
</script>

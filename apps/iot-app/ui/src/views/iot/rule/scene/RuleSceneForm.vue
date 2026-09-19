<template>
  <Dialog v-model="visible" :title="title" width="1100px">
    <el-form ref="formRef" v-loading="loading" :model="formData" :rules="rules" label-width="90px">
      <el-row :gutter="16">
        <el-col :span="16">
          <el-form-item label="规则名称" prop="name">
            <el-input
              v-model="formData.name"
              maxlength="50"
              placeholder="请输入规则名称"
              show-word-limit
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="状态" prop="status">
            <el-radio-group v-model="formData.status">
              <el-radio-button :value="0">启用</el-radio-button>
              <el-radio-button :value="1">停用</el-radio-button>
            </el-radio-group>
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="规则描述" prop="description">
        <el-input
          v-model="formData.description"
          maxlength="200"
          placeholder="请输入规则描述"
          show-word-limit
          type="textarea"
        />
      </el-form-item>

      <div class="section-title">触发条件</div>
      <div v-for="(trigger, index) in formData.triggers" :key="index" class="rule-row">
        <el-select v-model="trigger.type" class="rule-control" @change="resetTriggerScope(trigger)">
          <el-option label="匹配产品触发" :value="0" />
          <el-option label="指定设备触发" :value="1" />
        </el-select>
        <el-select
          v-model="trigger.productId"
          class="rule-control"
          filterable
          placeholder="选择产品"
          @change="changeTriggerProduct(trigger)"
        >
          <el-option
            v-for="product in products"
            :key="product.id"
            :label="product.name"
            :value="product.id"
          />
        </el-select>
        <el-select
          v-if="trigger.type === 1"
          v-model="trigger.deviceId"
          class="rule-control"
          filterable
          placeholder="选择设备"
        >
          <el-option
            v-for="device in devicesByProduct[trigger.productId ?? ''] ?? []"
            :key="device.id"
            :label="device.name || device.deviceKey || device.id"
            :value="device.id"
          />
        </el-select>
        <el-select
          v-model="trigger.identifier"
          class="rule-control"
          filterable
          placeholder="选择属性"
        >
          <el-option
            v-for="model in propertiesByProduct[trigger.productId ?? ''] ?? []"
            :key="model.identifier"
            :label="model.name"
            :value="model.identifier"
          />
        </el-select>
        <el-select v-model="trigger.operator" class="rule-operator" placeholder="比较条件">
          <el-option
            v-for="operator in operatorOptions"
            :key="operator.value"
            :label="operator.label"
            :value="operator.value"
          />
        </el-select>
        <el-input v-model="trigger.value" class="rule-value" placeholder="阈值" />
        <el-button
          :disabled="formData.triggers.length === 1"
          text
          type="danger"
          @click="removeTrigger(index)"
        >
          <Icon icon="ep:delete" />
        </el-button>
      </div>
      <el-button plain type="primary" @click="addTrigger">
        <Icon class="mr-5px" icon="ep:plus" />新增触发条件
      </el-button>

      <div class="section-title mt-24px">执行动作</div>
      <div v-for="(action, index) in formData.actions" :key="index" class="rule-row">
        <el-select v-model="action.type" class="rule-control" @change="resetActionScope(action)">
          <el-option label="产品生效" :value="1" />
          <el-option label="指定设备生效" :value="2" />
        </el-select>
        <el-select
          v-model="action.productId"
          class="rule-control"
          filterable
          placeholder="选择产品"
          @change="changeActionProduct(action)"
        >
          <el-option
            v-for="product in products"
            :key="product.id"
            :label="product.name"
            :value="product.id"
          />
        </el-select>
        <el-select
          v-if="action.type === 2"
          v-model="action.deviceId"
          class="rule-control"
          filterable
          placeholder="选择设备"
        >
          <el-option
            v-for="device in devicesByProduct[action.productId ?? ''] ?? []"
            :key="device.id"
            :label="device.name || device.deviceKey || device.id"
            :value="device.id"
          />
        </el-select>
        <el-select
          v-model="action.identifier"
          class="rule-control"
          filterable
          placeholder="选择服务"
        >
          <el-option
            v-for="model in servicesByProduct[action.productId ?? ''] ?? []"
            :key="model.identifier"
            :label="model.name"
            :value="model.identifier"
          />
        </el-select>
        <el-input v-model="action.params" class="action-params" placeholder="调用参数（可选）" />
        <el-button
          :disabled="formData.actions.length === 1"
          text
          type="danger"
          @click="removeAction(index)"
        >
          <Icon icon="ep:delete" />
        </el-button>
      </div>
      <el-button plain type="primary" @click="addAction">
        <Icon class="mr-5px" icon="ep:plus" />新增执行动作
      </el-button>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="loading" type="primary" @click="submit">确定</el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { SceneRuleApi } from '@/api/iot/rule/scene'
import type { EntityId, SceneRule, SceneRuleAction, SceneRuleTrigger } from '@/api/iot/rule/scene'
import { DeviceApi } from '@/api/iot/device/device'
import { ProductApi } from '@/api/iot/product/product'
import { ThingModelApi } from '@/api/iot/thingmodel'

interface OptionEntity {
  id: EntityId
  name?: string
  deviceKey?: string
}

interface ThingModelOption {
  identifier: string
  name: string
}

const emit = defineEmits<{ success: [] }>()
const message = useMessage()
const visible = ref(false)
const loading = ref(false)
const type = ref<'create' | 'update'>('create')
const formRef = ref()
const products = ref<OptionEntity[]>([])
const propertiesByProduct = reactive<Record<string, ThingModelOption[]>>({})
const servicesByProduct = reactive<Record<string, ThingModelOption[]>>({})
const devicesByProduct = reactive<Record<string, OptionEntity[]>>({})
const title = computed(() => (type.value === 'create' ? '新增场景联动规则' : '编辑场景联动规则'))
const operatorOptions = [
  { label: '等于', value: 'EQ' },
  { label: '不等于', value: 'NE' },
  { label: '大于', value: 'GT' },
  { label: '大于等于', value: 'GE' },
  { label: '小于', value: 'LT' },
  { label: '小于等于', value: 'LE' }
]

const newTrigger = (): SceneRuleTrigger => ({ type: 0, operator: 'EQ' })
const newAction = (): SceneRuleAction => ({ type: 1 })
const emptyForm = (): SceneRule => ({
  name: '',
  description: '',
  status: 0,
  triggers: [newTrigger()],
  actions: [newAction()]
})
const formData = ref<SceneRule>(emptyForm())
const rules = {
  name: [{ required: true, message: '请输入规则名称', trigger: 'blur' }],
  status: [{ required: true, message: '请选择状态', trigger: 'change' }]
}

const loadProducts = async () => {
  products.value = (await ProductApi.getSimpleProductList()) as unknown as OptionEntity[]
}

const loadProductOptions = async (productId?: EntityId) => {
  if (!productId) return
  const tasks: Promise<void>[] = []
  if (!propertiesByProduct[productId]) {
    tasks.push(
      ThingModelApi.getThingModelPage({
        pageNo: 1,
        pageSize: -1,
        productId,
        type: 'PROPERTY'
      }).then((page) => {
        propertiesByProduct[productId] = page.list ?? []
      })
    )
  }
  if (!servicesByProduct[productId]) {
    tasks.push(
      ThingModelApi.getThingModelPage({ pageNo: 1, pageSize: -1, productId, type: 'SERVICE' }).then(
        (page) => {
          servicesByProduct[productId] = page.list ?? []
        }
      )
    )
  }
  if (!devicesByProduct[productId]) {
    tasks.push(
      DeviceApi.getDevicePage({ pageNo: 1, pageSize: -1, productId }).then((page) => {
        devicesByProduct[productId] = page.list ?? []
      })
    )
  }
  await Promise.all(tasks)
}

const resetTriggerScope = (trigger: SceneRuleTrigger) => {
  if (trigger.type === 0) trigger.deviceId = undefined
}

const resetActionScope = (action: SceneRuleAction) => {
  if (action.type === 1) action.deviceId = undefined
}

const changeTriggerProduct = async (trigger: SceneRuleTrigger) => {
  trigger.deviceId = undefined
  trigger.identifier = undefined
  await loadProductOptions(trigger.productId)
}

const changeActionProduct = async (action: SceneRuleAction) => {
  action.deviceId = undefined
  action.identifier = undefined
  await loadProductOptions(action.productId)
}

const addTrigger = () => formData.value.triggers.push(newTrigger())
const removeTrigger = (index: number) => formData.value.triggers.splice(index, 1)
const addAction = () => formData.value.actions.push(newAction())
const removeAction = (index: number) => formData.value.actions.splice(index, 1)

const open = async (formType: 'create' | 'update', id?: EntityId) => {
  visible.value = true
  type.value = formType
  formData.value = emptyForm()
  formRef.value?.clearValidate()
  loading.value = true
  try {
    await loadProducts()
    if (id) {
      formData.value = await SceneRuleApi.get(id)
      await Promise.all(
        [...formData.value.triggers, ...formData.value.actions].map((item) =>
          loadProductOptions(item.productId)
        )
      )
    }
  } finally {
    loading.value = false
  }
}

const validateRows = () => {
  const invalidTrigger = formData.value.triggers.some(
    (item) =>
      !item.productId ||
      !item.identifier ||
      !item.operator ||
      item.value === undefined ||
      item.value === '' ||
      (item.type === 1 && !item.deviceId)
  )
  const invalidAction = formData.value.actions.some(
    (item) => !item.productId || !item.identifier || (item.type === 2 && !item.deviceId)
  )
  if (invalidTrigger || invalidAction) {
    message.warning('请完整填写触发条件和执行动作')
    return false
  }
  return true
}

const submit = async () => {
  if (!(await formRef.value?.validate()) || !validateRows()) return
  loading.value = true
  try {
    if (type.value === 'create') {
      await SceneRuleApi.create(formData.value)
      message.success('创建成功')
    } else {
      await SceneRuleApi.update(formData.value)
      message.success('修改成功')
    }
    visible.value = false
    emit('success')
  } finally {
    loading.value = false
  }
}

defineExpose({ open })
</script>

<style scoped>
.section-title {
  margin-bottom: 12px;
  padding-left: 8px;
  border-left: 3px solid var(--el-color-primary);
  font-size: 15px;
  font-weight: 600;
}

.rule-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}

.rule-control {
  width: 170px;
}

.rule-operator {
  width: 130px;
}

.rule-value {
  width: 120px;
}

.action-params {
  min-width: 180px;
  flex: 1;
}
</style>

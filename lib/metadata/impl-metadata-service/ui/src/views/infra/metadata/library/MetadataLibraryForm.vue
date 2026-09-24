<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="880px">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="130px"
    >
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="库名称" prop="displayName">
            <el-input v-model="formData.displayName" placeholder="如：订单能力" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="库编码" prop="code">
            <el-input v-model="formData.code" placeholder="例如 order" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="贡献者标识" prop="spec.contributorId">
            <el-input v-model="formData.spec.contributorId" placeholder="例如 order-lib" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="类型" prop="spec.kind">
            <el-select v-model="formData.spec.kind" class="w-full">
              <el-option label="业务库" value="BUSINESS" />
              <el-option label="内置库" value="BUILT_IN" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="包前缀" prop="spec.packagePrefix">
            <el-input v-model="formData.spec.packagePrefix" placeholder="例如 application.order" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="扫描包" prop="spec.scanPackage">
            <el-input v-model="formData.spec.scanPackage" placeholder="例如 application.order" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="说明" prop="spec.description">
        <el-input v-model="formData.spec.description" placeholder="可选，该库的职责说明" />
      </el-form-item>

      <el-form-item label="可被应用选择" prop="spec.applicationSelectable">
        <el-switch v-model="formData.spec.applicationSelectable" />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="dialogVisible = false">取消</el-button>
      <el-button :loading="submitLoading" type="primary" @click="submitForm">确定</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { computed, reactive, ref } from 'vue'
import { LibraryApi, type LibraryCommand } from '../../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataLibraryForm' })

const emit = defineEmits(['success'])
const message = useMessage()

const formRef = ref()
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formType = ref<'create' | 'update'>('create')
const formLoading = ref(false)
const submitLoading = ref(false)

const createForm = (): LibraryCommand => ({
  code: '',
  displayName: '',
  version: 1,
  status: 1,
  spec: {
    schemaVersion: 1,
    description: '',
    contributorId: '',
    packagePrefix: '',
    scanPackage: '',
    kind: 'BUSINESS',
    runtimeDependencies: [],
    supportedIdentityModes: [],
    applicationSelectable: true,
    dataScope: { tenantScoped: false, userScoped: false, departmentScoped: false }
  }
})

const formData = reactive<LibraryCommand>(createForm())

const formRules = computed(() => ({
  displayName: [{ required: true, message: '请输入库名称', trigger: 'blur' }],
  code: [{ required: true, message: '请输入库编码', trigger: 'blur' }],
  'spec.contributorId': [{ required: true, message: '请输入贡献者标识', trigger: 'blur' }],
  'spec.packagePrefix': [{ required: true, message: '请输入包前缀', trigger: 'blur' }],
  'spec.scanPackage': [{ required: true, message: '请输入扫描包', trigger: 'blur' }]
}))

const openForm = async (type: 'create' | 'update', id?: number) => {
  formType.value = type
  dialogTitle.value = type === 'create' ? '新增库' : '编辑库'
  dialogVisible.value = true
  Object.assign(formData, createForm())
  formRef.value?.resetFields?.()
  if (id) {
    await loadDetail(id)
  }
}

const loadDetail = async (id: number) => {
  formLoading.value = true
  try {
    const detail = await LibraryApi.detail(id)
    Object.assign(formData, {
      id: detail.id,
      code: detail.code,
      displayName: detail.displayName,
      version: detail.version,
      status: detail.status,
      spec: detail.spec
    })
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    formLoading.value = false
  }
}

const submitForm = async () => {
  await formRef.value.validate()
  submitLoading.value = true
  try {
    const saved =
      formType.value === 'create'
        ? await LibraryApi.add(formData)
        : await LibraryApi.update(formData)
    message.success('保存成功')
    dialogVisible.value = false
    emit('success', saved)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    submitLoading.value = false
  }
}

defineExpose({ open: openForm })
</script>

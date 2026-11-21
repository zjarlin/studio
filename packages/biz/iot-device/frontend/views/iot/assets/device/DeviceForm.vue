<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
    <section v-if="dialogVisible" class="generated-form--embedded">
        <header v-if="!readonly" class="generated-form__header">
            <strong v-if="showTitle">基本信息</strong>
            <div class="generated-form__actions">
                <el-button :disabled="!formReady" :loading="formLoading" type="primary"
                    @click="submitForm">保存基本信息</el-button>
                <el-button :disabled="formLoading || !formReady" @click="resetForm">重置修改</el-button>
            </div>
        </header>
        <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules"
            :disabled="readonly || formLoading || !formReady" label-position="top">
            <div :inert="readonly || formLoading">
                <div class="workspace-form__overview">
                    <el-descriptions class="workspace-form__summary" :column="summaryColumns" border>
                        <el-descriptions-item label="设备名称"
                            label-class-name="workspace-form__label--required"><el-form-item prop="name"><el-input
                                    aria-label="设备名称" v-model="formData.name"
                                    placeholder="请输入设备名称" /></el-form-item></el-descriptions-item>
                        <el-descriptions-item label="设备唯一标识"
                            label-class-name="workspace-form__label--required"><el-form-item prop="deviceKey"><el-input
                                    aria-label="设备唯一标识" v-model="formData.deviceKey"
                                    @input="identifierManual.deviceKey = true"
                                    placeholder="请输入设备唯一标识" /></el-form-item></el-descriptions-item>
                        <el-descriptions-item label="所属产品">{{ readSummary('product.name') }}</el-descriptions-item>
                        <el-descriptions-item label="设备状态"
                            label-class-name="workspace-form__label--required"><el-form-item prop="status"><el-select
                                    aria-label="设备状态" v-model="formData.status" clearable placeholder="请选择设备状态">
                                    <el-option v-for="item in getIntDictOptions('common_status')" :key="item.value"
                                        :label="item.label" :value="item.value" />
                                </el-select></el-form-item></el-descriptions-item>
                        <el-descriptions-item label="图片地址"><el-form-item prop="image">
                                <UploadImg v-model="formData.image" width="96px" height="96px" />
                            </el-form-item></el-descriptions-item>
                        <el-descriptions-item label="所属行业"><el-form-item prop="industryType"><el-input
                                    v-model="formData.industryType"
                                    placeholder="请输入所属行业" /></el-form-item></el-descriptions-item>
                        <el-descriptions-item label="安装日期"><el-form-item prop="installDate"><el-date-picker
                                    v-model="formData.installDate" class="!w-100%" type="date" value-format="YYYY-MM-DD"
                                    placeholder="请选择安装日期" /></el-form-item></el-descriptions-item>
                        <el-descriptions-item label="心跳保活时间（秒）"><el-form-item prop="keepaliveTime"><el-input-number
                                    v-model="formData.keepaliveTime" class="!w-100%"
                                    controls-position="right" /></el-form-item></el-descriptions-item>
                        <el-descriptions-item label="设备序列号"><el-form-item prop="serialNumber"><el-input
                                    v-model="formData.serialNumber"
                                    placeholder="请输入设备序列号" /></el-form-item></el-descriptions-item>
                        <el-descriptions-item label="视频地址"><el-form-item prop="videoUrl"><el-input
                                    v-model="formData.videoUrl"
                                    placeholder="请输入视频地址" /></el-form-item></el-descriptions-item>
                        <el-descriptions-item label="设备分类"><el-form-item prop="categoryIds"><el-select
                                    v-model="formData.categoryIds" clearable filterable multiple placeholder="请选择设备分类">
                                    <el-option v-for="item in categoriesOptions" :key="item.id"
                                        :label="relationOptionLabel(item)" :value="item.id" />
                                </el-select></el-form-item></el-descriptions-item>
                    </el-descriptions>
                </div>
                <div class="workspace-form__map">
                    <AMap ref="addressMapRef" class="w-100%"
                        :lnglat="{ address: formData.address ?? '', lng: formData.longitude ?? null, lat: formData.latitude ?? null }" />
                </div>
            </div>
        </el-form>

    </section>
</template>

<script setup lang="ts">
import { injectService } from '@zjarlin/cordis-ext/frontend/vue'
import { getIntDictOptions } from '@ui-kit/host'
import { pinyin } from 'pinyin-pro'
import { useWindowSize } from '@vueuse/core'
import { UploadImg } from '@ui-kit/components/UploadFile'
import AMap from '@ui-kit/components/Map/index.vue'
import {
    IOT_DEVICE_SERVICE_TOKEN,
    type EntityId,
    type EntityInput,
    type EntityRecord,
} from '../../../../../shared/index.ts'

type IotDeviceFormData = EntityInput & RelationFormValues
interface RelationFormValues {
    categoryIds?: EntityId[]
    categories?: RelationOption[]
}

defineOptions({ name: 'IotDeviceForm' })

const emit = defineEmits<{
    success: [id: EntityId | undefined]
}>()
const message = useMessage()
const { t } = useI18n()
const service = injectService(IOT_DEVICE_SERVICE_TOKEN)
const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const editingId = ref<EntityId>()
const formRef = ref()
const initialFormData = () => ({
    name: '',
    status: 1,
    address: '',
    deviceKey: '',
    image: '',
    industryType: '',
    installDate: undefined,
    keepaliveTime: undefined,
    latitude: undefined,
    longitude: undefined,
    serialNumber: '',
    videoUrl: '',
    categoryIds: []
}) as IotDeviceFormData
const formData = ref(initialFormData())
const formRules = reactive({
    name: [{ required: true, message: '设备名称不能为空', trigger: 'blur' }],
    status: [{ required: true, message: '设备状态不能为空', trigger: 'change' }],
    deviceKey: [{ required: true, message: '设备唯一标识不能为空', trigger: 'blur' }]
})
const addressMapRef = ref<{ form: { address?: string; lng?: number | string | null; lat?: number | string | null } }>()
interface RelationOption {
    id: EntityId
    name?: string
}

const categoriesOptions = ref<RelationOption[]>([])
const relationOptionLabel = (item: RelationOption) => item.name ?? String(item.id)

const loadRelationOptions = async () => {
    if (!service) return
    const categoriesOptionsResult = await service.getIotDeviceCategorySimpleList()
    categoriesOptions.value = Array.isArray(categoriesOptionsResult) ? categoriesOptionsResult : []
}

const identifierManual = reactive({ deviceKey: false })
const identifierSuppress = ref(false)
const toPinyinIdentifier = (value: unknown): string => {
    const words = pinyin(String(value ?? ''), { toneType: 'none', type: 'array' })
        .flatMap((word) => word.split(/[^a-zA-Z0-9]+/)).filter(Boolean)
    const identifier = words.map((word, index) => index === 0
        ? word.charAt(0).toLowerCase() + word.slice(1)
        : word.charAt(0).toUpperCase() + word.slice(1)).join('')
    return /^\d/.test(identifier) ? '_' + identifier : identifier
}

const updateIdentifierdeviceKey = () => {
    if (identifierSuppress.value || formType.value !== 'create' || identifierManual.deviceKey) return
    formData.value.deviceKey = toPinyinIdentifier(formData.value.name)
}

watch(() => formData.value.name, updateIdentifierdeviceKey, { flush: 'sync' })

const resetIdentifiers = () => {
    identifierManual.deviceKey = Boolean(formData.value.deviceKey)
    if (formType.value === 'create' && !identifierManual.deviceKey) {
        formData.value.deviceKey = toPinyinIdentifier(formData.value.name)
    }
}
const props = withDefaults(defineProps<{ readonly?: boolean; record?: object; showTitle?: boolean }>(), { readonly: false, showTitle: true })
const { width } = useWindowSize()
// 基本资料与其余字段合并成一张栅格：屏幕越宽列数越多。
const summaryColumns = computed(() => width.value < 720 ? 1 : width.value < 1100 ? Math.min(2, 4) : 4)
const savedDraft = ref('')
const formReady = ref(false)
const captureDraft = () => JSON.stringify([formData.value, addressMapRef.value?.form])
const rememberDraft = async () => {
    await nextTick()
    savedDraft.value = captureDraft()
}
const beforeLeave = async (): Promise<boolean> => {
    if (formLoading.value) return false
    if (!formReady.value || props.readonly || captureDraft() === savedDraft.value) return true
    try {
        await message.confirm('基本信息尚未保存，确认放弃修改？')
        return true
    } catch {
        return false
    }
}
const resetForm = async () => {
    if (await beforeLeave()) await open(formType.value, editingId.value)
}
const readSummary = (path: string): string => {
    const value = path.split('.').reduce<unknown>((value, key) => {
        return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
    }, props.record ?? formData.value)
    return value == null || value === '' ? '-' : String(value)
}


const open = async (type: 'create' | 'update', id?: EntityId, defaults?: Partial<IotDeviceFormData>, record?: EntityRecord) => {
    if (!service) return
    formReady.value = false
    formLoading.value = true
    identifierSuppress.value = true
    formType.value = type
    editingId.value = id

    dialogTitle.value = type === 'create' ? '新增设备' : '修改设备'
    formData.value = { ...initialFormData(), ...defaults }
    dialogVisible.value = true
    try {
        await loadRelationOptions()


        if (id !== undefined) {
            formData.value = { ...initialFormData(), ...(record ?? await service.getIotDevice(id)) }
            if (formData.value.categoryIds == null) formData.value.categoryIds = Array.isArray(formData.value.categories) ? formData.value.categories.map((item: RelationOption) => item.id) : []
        }

        formReady.value = true
    } finally {
        resetIdentifiers()
        identifierSuppress.value = false
        formLoading.value = false
        await nextTick()
        formRef.value?.clearValidate()
        await rememberDraft()
    }
}
defineExpose({ open, beforeLeave })


const submitForm = async () => {
    if (!service) return
    if (formLoading.value) return
    if (props.readonly || !formReady.value) return
    const mapForm = addressMapRef.value?.form
    if (mapForm) {
        if (mapForm.address !== undefined) formData.value.address = mapForm.address
        const mapLongitude = mapForm.lng === '' || mapForm.lng == null ? undefined : Number(mapForm.lng)
        const mapLatitude = mapForm.lat === '' || mapForm.lat == null ? undefined : Number(mapForm.lat)
        if (mapLongitude === undefined || Number.isFinite(mapLongitude)) {
            formData.value.longitude = mapLongitude
        }
        if (mapLatitude === undefined || Number.isFinite(mapLatitude)) {
            formData.value.latitude = mapLatitude
        }
    }

    const valid = await formRef.value?.validate().catch(() => false)
    if (!valid) {
        await nextTick()
        formRef.value?.scrollToField(Object.keys(formRules).find((key) => formRef.value?.getField?.(key)?.validateState === 'error'))
        return
    }
    const inputFields = formType.value === 'create' ? ['name', 'status', 'address', 'deviceKey', 'image', 'industryType', 'installDate', 'keepaliveTime', 'latitude', 'longitude', 'serialNumber', 'videoUrl', 'categoryIds'] : ['id', 'name', 'status', 'address', 'deviceKey', 'image', 'industryType', 'installDate', 'keepaliveTime', 'latitude', 'longitude', 'serialNumber', 'videoUrl', 'categoryIds']
    const input = Object.fromEntries(inputFields.map((key) => [key, formData.value[key]]))
    if ('installDate' in input) input.installDate = formData.value.installDate ? String(formData.value.installDate).replace(' ', 'T') : null
    formLoading.value = true
    try {
        let savedId: EntityId | undefined
        if (formType.value === 'create') {
            const created = await service.createIotDevice(input)
            savedId = created.id
            message.success(t('common.createSuccess'))
        } else {
            await service.updateIotDevice(input)
            savedId = editingId.value
            message.success(t('common.updateSuccess'))
        }
        editingId.value = savedId
        formType.value = 'update'
        formData.value.id = savedId
        formLoading.value = false
        await rememberDraft()
        emit('success', savedId)
    } finally {
        formLoading.value = false
    }
}
</script>
<style scoped>
.generated-form__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
}

.generated-form__actions {
    display: flex;
    gap: 8px;
    margin-left: auto;
}

.workspace-form__overview {
    display: flex;
    align-items: flex-start;
    gap: 12px;
}

.workspace-form__image {
    flex: 0 0 112px;
}

.workspace-form__summary {
    flex: 1;
    min-width: 0;
}

.workspace-form__summary :deep(.el-form-item) {
    margin: 0;
}

.workspace-form__summary :deep(.el-form-item__error) {
    position: static;
}

.workspace-form__summary :deep(.el-select) {
    width: 100%;
}

.workspace-form__summary :deep(.workspace-form__label--required)::before {
    margin-right: 4px;
    color: var(--el-color-danger);
    content: '*';
}

.workspace-form__map {
    margin-top: 12px;
}

@media (max-width: 640px) {
    .workspace-form__overview {
        flex-wrap: wrap;
    }

    .workspace-form__summary {
        flex-basis: 100%;
    }
}
</style>

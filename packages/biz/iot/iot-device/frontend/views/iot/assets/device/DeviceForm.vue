<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <section v-if="dialogVisible" class="generated-form--embedded">
    <header v-if="!readonly" class="generated-form__header">
      <strong v-if="showTitle">基本信息</strong>
      <div class="generated-form__actions">
        <UiButton
          :disabled="!formReady"
          :loading="formLoading"
          type="primary"
          @click="submitForm"
          >保存基本信息</UiButton
        >
        <UiButton :disabled="formLoading || !formReady" @click="resetForm"
          >重置修改</UiButton
        >
      </div>
    </header>
    <UiForm
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      :disabled="readonly || formLoading || !formReady"
      label-position="top"
    >
      <div :inert="readonly || formLoading">
        <h3
          class="workspace-form__section-title m-0 mb-2 text-[14px] text-strong"
        >
          必填信息
        </h3>
        <UiDescriptions
          class="workspace-form__summary"
          :column="summaryColumns"
          border
        >
          <UiDescriptionsItem
            label="设备名称"
            label-class-name="workspace-form__label--required"
            ><UiFormItem prop="name"
              ><UiInput
                aria-label="设备名称"
                v-model="formData.name"
                placeholder="请输入设备名称" /></UiFormItem
          ></UiDescriptionsItem>
          <!-- 标识由名称派生、保存后不可改：标签不带必填星号，否则用户会去找一个
                    「我没填、也不让我填」的必填项。 -->
          <UiDescriptionsItem label="设备唯一标识"
            ><UiFormItem prop="deviceKey"
              ><UiInput
                aria-label="设备唯一标识"
                :model-value="formData.deviceKey"
                readonly
                placeholder="填写设备名称后自动生成，保存后不可修改" /></UiFormItem
          ></UiDescriptionsItem>
          <UiDescriptionsItem
            label="设备状态"
            label-class-name="workspace-form__label--required"
            ><UiFormItem prop="status"
              ><UiSelect
                aria-label="设备状态"
                v-model="formData.status"
                clearable
                placeholder="请选择设备状态"
              >
                <UiOption
                  v-for="item in getIntDictOptions('common_status')"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                /> </UiSelect></UiFormItem
          ></UiDescriptionsItem>
        </UiDescriptions>
        <h3
          class="workspace-form__section-title m-0 mt-5 mb-2 text-[14px] text-strong"
        >
          选填信息
        </h3>
        <UiDescriptions
          class="workspace-form__summary"
          :column="summaryColumns"
          border
        >
          <UiDescriptionsItem label="所属产品">{{
            readSummary("product.name")
          }}</UiDescriptionsItem>
          <UiDescriptionsItem label="图片地址"
            ><UiFormItem prop="image">
              <UploadImg
                v-model="formData.image"
                width="96px"
                height="96px"
              /> </UiFormItem
          ></UiDescriptionsItem>
          <UiDescriptionsItem label="所属行业"
            ><UiFormItem prop="industryType"
              ><UiInput
                v-model="formData.industryType"
                placeholder="请输入所属行业" /></UiFormItem
          ></UiDescriptionsItem>
          <UiDescriptionsItem label="安装日期"
            ><UiFormItem prop="installDate"
              ><UiDatePicker
                v-model="formData.installDate"
                class="!w-100%"
                type="date"
                value-format="YYYY-MM-DD"
                placeholder="请选择安装日期" /></UiFormItem
          ></UiDescriptionsItem>
          <UiDescriptionsItem label="心跳保活时间（秒）"
            ><UiFormItem prop="keepaliveTime"
              ><UiInputNumber
                v-model="formData.keepaliveTime"
                class="!w-100%"
                controls-position="right" /></UiFormItem
          ></UiDescriptionsItem>
          <UiDescriptionsItem label="设备序列号"
            ><UiFormItem prop="serialNumber"
              ><UiInput
                v-model="formData.serialNumber"
                placeholder="请输入设备序列号" /></UiFormItem
          ></UiDescriptionsItem>
          <UiDescriptionsItem label="视频地址"
            ><UiFormItem prop="videoUrl"
              ><UiInput
                v-model="formData.videoUrl"
                placeholder="请输入视频地址" /></UiFormItem
          ></UiDescriptionsItem>
          <UiDescriptionsItem label="设备分类"
            ><UiFormItem prop="categoryIds"
              ><UiSelect
                v-model="formData.categoryIds"
                clearable
                filterable
                multiple
                placeholder="请选择设备分类"
              >
                <UiOption
                  v-for="item in categoriesOptions"
                  :key="item.id"
                  :label="relationOptionLabel(item)"
                  :value="item.id"
                /> </UiSelect></UiFormItem
          ></UiDescriptionsItem>
        </UiDescriptions>
        <!-- 地图只在展开时挂载：高德脚本与 522px 高度不该是每次改台账的固定成本。 -->
        <UiCollapse v-model="mapSections" class="workspace-form__map mt-4">
          <UiCollapseItem title="地图位置（点击展开）" name="map">
            <AMap
              v-if="mapSections.includes('map')"
              ref="addressMapRef"
              class="w-100%"
              :lnglat="{
                address: formData.address ?? '',
                lng: formData.longitude ?? null,
                lat: formData.latitude ?? null,
              }"
            />
          </UiCollapseItem>
        </UiCollapse>
      </div>
    </UiForm>
  </section>
</template>
<script setup lang="ts">
import { UiButton, UiForm, UiDescriptions, UiDescriptionsItem, UiFormItem, UiInput, UiSelect, UiOption, UiDatePicker, UiInputNumber, UiCollapse, UiCollapseItem } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { ref, reactive, computed, watch, nextTick } from "vue";
import { useMessage } from "@zjarlin/ui-ports/host";
import { useI18n } from "@zjarlin/i18n/host";
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import { getIntDictOptions } from "@zjarlin/system-dict-ui/dict";
import { identifierFromName } from "@zjarlin/ui-foundation/value/name-identifier";
import { useWindowSize } from "@vueuse/core";
import { UploadImg } from "@zjarlin/ui-uploader/upload-file";
import AMap from "@zjarlin/ui-map-picker/map/Map.vue";
import {
  IOT_DEVICE_SERVICE_TOKEN,
  type EntityId,
  type EntityRecord,
  type IotDeviceFormData,
  type RelationOption,
} from "../../../../../shared/index.ts";
defineOptions({ name: "IotDeviceForm" });
const emit = defineEmits<{
  success: [id: EntityId | undefined];
}>();
const message = useMessage();
const { t } = useI18n();
const service = useService(IOT_DEVICE_SERVICE_TOKEN, { optional: true });
const dialogVisible = ref(false);
const dialogTitle = ref("");
const formLoading = ref(false);
const formType = ref<"create" | "update">("create");
const editingId = ref<EntityId>();
const formRef = ref();
const initialFormData = () =>
  ({
    name: "",
    status: 1,
    address: "",
    deviceKey: "",
    image: "",
    industryType: "",
    installDate: undefined,
    keepaliveTime: undefined,
    latitude: undefined,
    longitude: undefined,
    serialNumber: "",
    videoUrl: "",
    categoryIds: [],
  }) as IotDeviceFormData;
const formData = ref(initialFormData());
const formRules = reactive({
  name: [{ required: true, message: "设备名称不能为空", trigger: "blur" }],
  status: [{ required: true, message: "设备状态不能为空", trigger: "change" }],
  // 设备唯一标识**不在这里校验**：它由名称派生且输入框只读，名称为空时它自然为空，
  // 再挂一条「标识不能为空」只会让用户看到一条自己改不了的红字。
});
const addressMapRef = ref<{
  form: {
    address?: string;
    lng?: number | string | null;
    lat?: number | string | null;
  };
}>();
const mapSections = ref<string[]>([]);
const categoriesOptions = ref<RelationOption[]>([]);
const relationOptionLabel = (item: RelationOption) =>
  item.name ?? String(item.id);
const loadRelationOptions = async () => {
  if (!service) return;
  const categoriesOptionsResult =
    await service.getIotDeviceCategorySimpleList();
  categoriesOptions.value = Array.isArray(categoriesOptionsResult)
    ? categoriesOptionsResult
    : [];
};
/**
 * 设备唯一标识由设备名称派生（中文转拼音），**保存后不再变化**。
 *
 * 与产品同一口径：页面只显示，落库口径在后端 `grm-asset-write.ts`（新建按 `name` 派生、
 * 更新丢弃该字段）。这里不再保留「用户手改标识」的开关 —— 标识一旦被改，
 * 采集绑定、告警规则、组态点位全部按旧值对齐，等于静默断开现场。
 */
const syncDeviceKey = () => {
  if (formType.value !== "create") return;
  formData.value.deviceKey = identifierFromName(formData.value.name);
};
watch(() => formData.value.name, syncDeviceKey, { flush: "sync" });
const resetIdentifiers = () => {
  if (formType.value === "create")
    formData.value.deviceKey = identifierFromName(formData.value.name);
};
const props = withDefaults(
  defineProps<{ readonly?: boolean; record?: object; showTitle?: boolean }>(),
  { readonly: false, showTitle: true },
);
const { width } = useWindowSize();
// 基本资料与其余字段合并成一张栅格：屏幕越宽列数越多。
const summaryColumns = computed(() =>
  width.value < 720 ? 1 : width.value < 1100 ? Math.min(2, 4) : 4,
);
const savedDraft = ref("");
const formReady = ref(false);
const captureDraft = () =>
  JSON.stringify([formData.value, addressMapRef.value?.form]);
const rememberDraft = async () => {
  await nextTick();
  savedDraft.value = captureDraft();
};
const beforeLeave = async (): Promise<boolean> => {
  if (formLoading.value) return false;
  if (!formReady.value || props.readonly || captureDraft() === savedDraft.value)
    return true;
  try {
    await message.confirm("基本信息尚未保存，确认放弃修改？");
    return true;
  } catch {
    return false;
  }
};
const resetForm = async () => {
  if (await beforeLeave()) await open(formType.value, editingId.value);
};
const readSummary = (path: string): string => {
  const value = path.split(".").reduce<unknown>((value, key) => {
    return value && typeof value === "object"
      ? (value as Record<string, unknown>)[key]
      : undefined;
  }, props.record ?? formData.value);
  return value == null || value === "" ? "-" : String(value);
};
const open = async (
  type: "create" | "update",
  id?: EntityId,
  defaults?: Partial<IotDeviceFormData>,
  record?: EntityRecord,
) => {
  if (!service) return;
  formReady.value = false;
  formLoading.value = true;
  formType.value = type;
  editingId.value = id;
  dialogTitle.value = type === "create" ? "新增设备" : "修改设备";
  formData.value = { ...initialFormData(), ...defaults };
  mapSections.value = [];
  dialogVisible.value = true;
  try {
    await loadRelationOptions();
    if (id !== undefined) {
      formData.value = {
        ...initialFormData(),
        ...(record ?? (await service.getIotDevice(id))),
      };
      if (formData.value.categoryIds == null)
        formData.value.categoryIds = Array.isArray(formData.value.categories)
          ? formData.value.categories.map((item: RelationOption) => item.id)
          : [];
    }
    formReady.value = true;
  } finally {
    resetIdentifiers();
    formLoading.value = false;
    await nextTick();
    formRef.value?.clearValidate();
    await rememberDraft();
  }
};
defineExpose({ open, beforeLeave });
const submitForm = async () => {
  if (!service) return;
  if (formLoading.value) return;
  if (props.readonly || !formReady.value) return;
  const mapForm = addressMapRef.value?.form;
  if (mapForm) {
    if (mapForm.address !== undefined) formData.value.address = mapForm.address;
    const mapLongitude =
      mapForm.lng === "" || mapForm.lng == null
        ? undefined
        : Number(mapForm.lng);
    const mapLatitude =
      mapForm.lat === "" || mapForm.lat == null
        ? undefined
        : Number(mapForm.lat);
    if (mapLongitude === undefined || Number.isFinite(mapLongitude)) {
      formData.value.longitude = mapLongitude;
    }
    if (mapLatitude === undefined || Number.isFinite(mapLatitude)) {
      formData.value.latitude = mapLatitude;
    }
  }
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) {
    await nextTick();
    formRef.value?.scrollToField(
      Object.keys(formRules).find(
        (key) => formRef.value?.getField?.(key)?.validateState === "error",
      ),
    );
    return;
  }
  const inputFields =
    formType.value === "create"
      ? [
          "name",
          "status",
          "address",
          "deviceKey",
          "image",
          "industryType",
          "installDate",
          "keepaliveTime",
          "latitude",
          "longitude",
          "serialNumber",
          "videoUrl",
          "categoryIds",
        ]
      : [
          "id",
          "name",
          "status",
          "address",
          "deviceKey",
          "image",
          "industryType",
          "installDate",
          "keepaliveTime",
          "latitude",
          "longitude",
          "serialNumber",
          "videoUrl",
          "categoryIds",
        ];
  const input = Object.fromEntries(
    inputFields.map((key) => [key, formData.value[key]]),
  );
  if ("installDate" in input)
    input.installDate = formData.value.installDate
      ? String(formData.value.installDate).replace(" ", "T")
      : null;
  formLoading.value = true;
  try {
    let savedId: EntityId | undefined;
    if (formType.value === "create") {
      const created = await service.createIotDevice(input);
      savedId = created.id;
      message.success(t("common.createSuccess"));
    } else {
      await service.updateIotDevice(input);
      savedId = editingId.value;
      message.success(t("common.updateSuccess"));
    }
    editingId.value = savedId;
    formType.value = "update";
    formData.value.id = savedId;
    formLoading.value = false;
    await rememberDraft();
    emit("success", savedId);
  } finally {
    formLoading.value = false;
  }
};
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
  content: "*";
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

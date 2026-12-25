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
        <div class="workspace-form__overview">
          <div class="workspace-form__image">
            <UiFormItem label="产品图片" prop="image">
              <UploadImg
                v-model="formData.image"
                :disabled="readonly || formLoading"
                width="112px"
                height="112px"
              />
            </UiFormItem>
          </div>
          <UiDescriptions
            class="workspace-form__summary"
            :column="summaryColumns"
            border
          >
            <UiDescriptionsItem
              label="产品名称"
              label-class-name="workspace-form__label--required"
              ><UiFormItem prop="name"
                ><UiInput
                  aria-label="产品名称"
                  v-model="formData.name"
                  placeholder="请输入产品名称" /></UiFormItem
            ></UiDescriptionsItem>
            <UiDescriptionsItem label="产品标识"
              ><UiFormItem prop="productKey"
                ><UiInput
                  aria-label="产品标识"
                  :model-value="formData.productKey"
                  readonly
                  placeholder="填写产品名称后自动生成，保存后不可修改" /></UiFormItem
            ></UiDescriptionsItem>
            <UiDescriptionsItem label="产品分类"
              ><UiFormItem prop="categoryId"
                ><UiTreeSelect
                  aria-label="产品分类"
                  v-model="formData.categoryId"
                  :data="categoryOptions"
                  :props="categoryOptionsProps"
                  :filter-node-method="filterCategoryIdTreeNode"
                  check-strictly
                  default-expand-all
                  filterable
                  clearable
                  node-key="id"
                  placeholder="不分类（可选）" /></UiFormItem
            ></UiDescriptionsItem>
          </UiDescriptions>
        </div>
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
          <UiDescriptionsItem label="产品型号"
            ><UiFormItem prop="model"
              ><UiInput
                aria-label="产品型号"
                v-model="formData.model"
                placeholder="请输入产品型号" /></UiFormItem
          ></UiDescriptionsItem>
          <UiDescriptionsItem label="描述" :span="wideSpan"
            ><UiFormItem prop="description"
              ><UiInput
                v-model="formData.description"
                :rows="3"
                placeholder="请输入描述"
                type="textarea" /></UiFormItem
          ></UiDescriptionsItem>
          <UiDescriptionsItem label="备注" :span="wideSpan"
            ><UiFormItem prop="remark"
              ><UiInput
                v-model="formData.remark"
                :rows="3"
                placeholder="请输入备注"
                type="textarea" /></UiFormItem
          ></UiDescriptionsItem>
        </UiDescriptions>
      </div>
    </UiForm>
  </section>
</template>
<script setup lang="ts">
import { UiButton, UiForm, UiFormItem, UiDescriptions, UiDescriptionsItem, UiInput, UiTreeSelect } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { ref, reactive, computed, watch, nextTick } from "vue";
import { useMessage } from "@zjarlin/ui-ports/host";
import { useI18n } from "@zjarlin/i18n/host";
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import { identifierFromName } from "@zjarlin/ui-foundation/value/name-identifier";
import { useWindowSize } from "@vueuse/core";
import { UploadImg } from "@zjarlin/ui-uploader/upload-file";
import {
  IOT_DEVICE_SERVICE_TOKEN,
  type EntityId,
  type EntityRecord,
  type IotProductFormData,
  type RelationOption,
  type TreeNode,
} from "../../../../../shared/index.ts";
defineOptions({ name: "IotProductForm" });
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
    description: "",
    remark: "",
    icon: "",
    image: "",
    model: "",
    productKey: "",
    categoryId: undefined,
  }) as IotProductFormData;
const formData = ref(initialFormData());
const formRules = reactive({
  name: [{ required: true, message: "产品名称不能为空", trigger: "blur" }],
});
const categoryOptions = ref<TreeNode[]>([]);
const categoryOptionsProps = { children: "children", label: "name" };
/**
 * 分类选择器的过滤谓词。
 *
 * 参数类型用 `RelationOption`（只有 id + name 的候选）：这是选择器真正需要的东西，
 * 而 `el-tree-select` 传进来的就是分类树节点。此前这里写的是一个全局不存在的
 * `RelationTreeNode`，仅因宿主 tsconfig 把本包排除才没报错。
 */
const filterCategoryIdTreeNode = (value: string, data: RelationOption) => {
  return !value || String(data.name ?? "").includes(value);
};
const loadRelationOptions = async () => {
  if (!service) return;
  categoryOptions.value = await service.getIotProductCategoryTree();
};
/**
 * 产品标识由产品名称派生（中文转拼音），**保存后不再变化**。
 *
 * 页面只做显示：新增时跟着名称实时刷新，编辑已有记录时原样展示库里那个值（`open()` 会
 * 先从后端取回记录）。真正的落库口径在后端（`grm-asset-write.ts`：新建时按 `name` 派生、
 * 更新时丢弃该字段），所以绕过表单直接打接口也改不动标识。
 */
const syncProductKey = () => {
  if (formType.value !== "create") return;
  formData.value.productKey = identifierFromName(formData.value.name);
};
watch(() => formData.value.name, syncProductKey, { flush: "sync" });
const resetIdentifiers = () => {
  if (formType.value === "create")
    formData.value.productKey = identifierFromName(formData.value.name);
};
const props = withDefaults(
  defineProps<{ readonly?: boolean; record?: object; showTitle?: boolean }>(),
  { readonly: false, showTitle: true },
);
const { width } = useWindowSize();
// 基本资料与其余字段合并成一张栅格：屏幕越宽列数越多，长文本占两列。
// 列数上限来自元数据 summaryColumns=3，与 Studio 生成结果保持一致。
const summaryColumns = computed(() =>
  width.value < 720 ? 1 : width.value < 1100 ? Math.min(2, 3) : 3,
);
const wideSpan = computed(() => Math.min(2, summaryColumns.value));
const savedDraft = ref("");
const formReady = ref(false);
const captureDraft = () => JSON.stringify([formData.value]);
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
const open = async (
  type: "create" | "update",
  id?: EntityId,
  defaults?: Partial<IotProductFormData>,
  record?: EntityRecord,
) => {
  if (!service) return;
  formReady.value = false;
  formLoading.value = true;
  formType.value = type;
  editingId.value = id;
  dialogTitle.value = type === "create" ? "新增产品" : "修改产品";
  formData.value = { ...initialFormData(), ...defaults };
  dialogVisible.value = true;
  try {
    await loadRelationOptions();
    if (id !== undefined) {
      formData.value = {
        ...initialFormData(),
        ...(record ?? (await service.getIotProduct(id))),
      };
      if (formData.value.categoryId == null)
        formData.value.categoryId = formData.value.category?.id;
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
          "description",
          "remark",
          "icon",
          "image",
          "model",
          "productKey",
          "categoryId",
        ]
      : [
          "id",
          "name",
          "description",
          "remark",
          "icon",
          "image",
          "model",
          "productKey",
          "categoryId",
        ];
  const input = Object.fromEntries(
    inputFields.map((key) => [key, formData.value[key]]),
  );
  formLoading.value = true;
  try {
    let savedId: EntityId | undefined;
    if (formType.value === "create") {
      const created = await service.createIotProduct(input);
      savedId = created.id;
      message.success(t("common.createSuccess"));
    } else {
      await service.updateIotProduct(input);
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
@media (max-width: 640px) {
  .workspace-form__overview {
    flex-wrap: wrap;
  }
  .workspace-form__summary {
    flex-basis: 100%;
  }
}
</style>

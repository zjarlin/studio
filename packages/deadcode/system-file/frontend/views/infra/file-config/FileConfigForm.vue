<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle">
    <UiForm
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="130px"
    >
      <UiFormItem label="配置名" prop="name">
        <UiInput v-model="formData.name" placeholder="请输入配置名" />
      </UiFormItem>
      <UiFormItem label="备注" prop="remark">
        <UiInput v-model="formData.remark" placeholder="请输入备注" />
      </UiFormItem>
      <UiFormItem label="存储器" prop="storage">
        <UiSelect
          v-model="formData.storage"
          :disabled="formData.id !== undefined"
          placeholder="请选择存储器"
        >
          <UiOption
            v-for="dict in getDictOptions(DICT_TYPE.INFRA_FILE_STORAGE)"
            :key="dict.value"
            :label="dict.label"
            :value="parseInt(String(dict.value), 10)"
          />
        </UiSelect>
      </UiFormItem>
      <!-- 数据库 -->
      <!-- 本地 / FTP / SFTP -->
      <UiFormItem
        v-if="formData.storage === 10 || isFtpStorage"
        label="基础路径"
        prop="config.basePath"
      >
        <UiInput
          v-model="formData.config.basePath"
          placeholder="请输入基础路径"
        />
      </UiFormItem>
      <UiFormItem v-if="isFtpStorage" label="主机地址" prop="config.host">
        <UiInput v-model="formData.config.host" placeholder="请输入主机地址" />
      </UiFormItem>
      <UiFormItem v-if="isFtpStorage" label="主机端口" prop="config.port">
        <UiInputNumber
          v-model="formData.config.port"
          :min="0"
          placeholder="请输入主机端口"
        />
      </UiFormItem>
      <UiFormItem v-if="isFtpStorage" label="用户名" prop="config.username">
        <UiInput v-model="formData.config.username" placeholder="请输入密码" />
      </UiFormItem>
      <UiFormItem v-if="isFtpStorage" label="密码" prop="config.password">
        <UiInput v-model="formData.config.password" placeholder="请输入密码" />
      </UiFormItem>
      <UiFormItem
        v-if="formData.storage === 11"
        label="连接模式"
        prop="config.mode"
      >
        <UiRadioGroup v-model="formData.config.mode">
          <UiRadio key="Active" value="Active">主动模式</UiRadio>
          <UiRadio key="Passive" value="Passive">被动模式</UiRadio>
        </UiRadioGroup>
      </UiFormItem>
      <!-- S3 -->
      <UiFormItem
        v-if="formData.storage === 20"
        label="节点地址"
        prop="config.endpoint"
      >
        <UiInput
          v-model="formData.config.endpoint"
          placeholder="请输入节点地址"
        />
      </UiFormItem>
      <UiFormItem
        v-if="formData.storage === 20"
        label="存储 bucket"
        prop="config.bucket"
      >
        <UiInput v-model="formData.config.bucket" placeholder="请输入 bucket" />
      </UiFormItem>
      <UiFormItem
        v-if="formData.storage === 20"
        label="accessKey"
        prop="config.accessKey"
      >
        <UiInput
          v-model="formData.config.accessKey"
          placeholder="请输入 accessKey"
        />
      </UiFormItem>
      <UiFormItem
        v-if="formData.storage === 20"
        label="accessSecret"
        prop="config.accessSecret"
      >
        <UiInput
          v-model="formData.config.accessSecret"
          placeholder="请输入 accessSecret"
        />
      </UiFormItem>
      <UiFormItem
        v-if="formData.storage === 20"
        label="是否 Path Style"
        prop="config.enablePathStyleAccess"
      >
        <UiRadioGroup v-model="formData.config.enablePathStyleAccess">
          <UiRadio key="true" :value="true">启用</UiRadio>
          <UiRadio key="false" :value="false">禁用</UiRadio>
        </UiRadioGroup>
      </UiFormItem>
      <!-- 通用 -->
      <UiFormItem v-if="formData.storage === 20" label="自定义域名">
        <!-- 无需参数校验，所以去掉 prop -->
        <UiInput
          v-model="formData.config.domain"
          placeholder="请输入自定义域名"
        />
      </UiFormItem>
      <UiFormItem
        v-else-if="formData.storage"
        label="自定义域名"
        prop="config.domain"
      >
        <UiInput
          v-model="formData.config.domain"
          placeholder="请输入自定义域名"
        />
      </UiFormItem>
    </UiForm>
    <template #footer>
      <UiButton :disabled="formLoading" type="primary" @click="submitForm"
        >确 定</UiButton
      >
      <UiButton @click="dialogVisible = false">取 消</UiButton>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import {
  FileConfigService,
  type FileConfigInput,
} from "@studio/deadcode/system-file/shared";
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import type { EntityId } from "@zjarlin/grm-db-core";
import { DICT_TYPE, getDictOptions } from "@zjarlin/system-dict/dict";
import {
  UiButton,
  UiForm,
  UiFormItem,
  UiInput,
  UiInputNumber,
  UiOption,
  UiRadio,
  UiRadioGroup,
  UiSelect,
  type FormRules,
} from "@zjarlin/ui-overlay";
import { useMessage } from "@zjarlin/ui-ports/host/message";
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const fileConfig = useService(FileConfigService);
defineOptions({ name: "InfraFileConfigForm" });
const { t } = useI18n(); // 国际化
const message = useMessage(); // 消息弹窗
const dialogVisible = ref(false); // 弹窗的是否展示
const dialogTitle = ref(""); // 弹窗的标题
const formLoading = ref(false); // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref(""); // 表单的类型：create - 新增；update - 修改
const formData = ref<FileConfigInput>({
  id: undefined,
  name: "",
  storage: 0,
  remark: "",
  config: {},
});
const isFtpStorage = computed(
  () => formData.value.storage === 11 || formData.value.storage === 12,
);
const formRules = reactive<FormRules>({
  name: [{ required: true, message: "配置名不能为空", trigger: "blur" }],
  storage: [{ required: true, message: "存储器不能为空", trigger: "change" }],
  config: {
    basePath: [
      { required: true, message: "基础路径不能为空", trigger: "blur" },
    ],
    host: [{ required: true, message: "主机地址不能为空", trigger: "blur" }],
    port: [{ required: true, message: "主机端口不能为空", trigger: "blur" }],
    username: [{ required: true, message: "用户名不能为空", trigger: "blur" }],
    password: [{ required: true, message: "密码不能为空", trigger: "blur" }],
    mode: [{ required: true, message: "连接模式不能为空", trigger: "change" }],
    endpoint: [
      { required: true, message: "节点地址不能为空", trigger: "blur" },
    ],
    bucket: [
      { required: true, message: "存储 bucket 不能为空", trigger: "blur" },
    ],
    accessKey: [
      { required: true, message: "accessKey 不能为空", trigger: "blur" },
    ],
    accessSecret: [
      { required: true, message: "accessSecret 不能为空", trigger: "blur" },
    ],
    enablePathStyleAccess: [
      {
        required: true,
        message: "是否 PathStyle 访问不能为空",
        trigger: "change",
      },
    ],
    domain: [
      { required: true, message: "自定义域名不能为空", trigger: "blur" },
    ],
  } as FormRules,
});
const formRef = ref(); // 表单 Ref
/** 打开弹窗 */
const open = async (type: string, id?: EntityId) => {
  dialogVisible.value = true;
  dialogTitle.value = t("action." + type);
  formType.value = type;
  resetForm();
  // 修改时，设置数据
  if (id !== undefined) {
    formLoading.value = true;
    try {
      formData.value = await fileConfig.getFileConfig(id);
    } finally {
      formLoading.value = false;
    }
  }
};
defineExpose({ open }); // 提供 open 方法，用于打开弹窗
/** 提交表单 */
const emit = defineEmits(["success"]); // 定义 success 事件，用于操作成功后的回调
const submitForm = async () => {
  // 校验表单
  if (!formRef) return;
  const valid = await formRef.value.validate();
  if (!valid) return;
  // 提交请求
  formLoading.value = true;
  try {
    const data = formData.value;
    if (formType.value === "create") {
      await fileConfig.createFileConfig(data);
      message.success(t("common.createSuccess"));
    } else {
      await fileConfig.updateFileConfig(data);
      message.success(t("common.updateSuccess"));
    }
    dialogVisible.value = false;
    // 发送操作成功的事件
    emit("success");
  } finally {
    formLoading.value = false;
  }
};
/** 重置表单 */
const resetForm = () => {
  formData.value = {
    id: undefined,
    name: "",
    storage: undefined,
    remark: "",
    config: {},
  };
  formRef.value?.resetFields();
};
</script>

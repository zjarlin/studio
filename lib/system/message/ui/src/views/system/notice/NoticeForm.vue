<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="900">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="80px"
      :disabled="disabled"
    >
      <el-row :gutter="16">
        <el-col :span="24">
          <el-form-item label="公告标题" prop="title">
            <el-input v-model="formData.title" placeholder="请输入公告标题" />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="公告类型" prop="type">
            <el-select
              v-model="formData.type"
              clearable
              placeholder="请选择公告类型"
            >
              <!-- why 用字符串字典：后端 type/messageType 取值为 notice / announcement，parseInt 会得到 NaN key 导致下拉无限重渲染 -->
              <el-option
                v-for="dict in getStrDictOptions(DICT_TYPE.SYSTEM_NOTICE_TYPE)"
                :key="dict.value"
                :label="dict.label"
                :value="dict.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="级别" prop="level">
            <el-select
              v-model="formData.level"
              clearable
              placeholder="请选择公告级别"
            >
              <el-option
                v-for="item in NoticeApi.NOTICE_LEVEL_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="状态" prop="status">
            <el-select
              v-model="formData.status"
              clearable
              placeholder="请选择状态"
            >
              <el-option
                v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)"
                :key="dict.value"
                :label="dict.label"
                :value="dict.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="发布部门" prop="publisherDept">
            <el-input
              v-model="formData.publisherDept"
              placeholder="请输入发布部门"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="发布时间" prop="publishedTime">
            <el-date-picker
              v-model="formData.publishedTime"
              class="!w-100%"
              type="datetime"
              value-format="YYYY-MM-DD HH:mm:ss"
              placeholder="为空则使用当前时间"
            />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="公告内容" prop="content">
            <Editor
              v-model="formData.content"
              height="180px"
              :readonly="disabled"
            />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="角色作用域" prop="roleIds">
            <el-select
              v-model="formData.roleIds"
              clearable
              collapse-tags
              collapse-tags-tooltip
              filterable
              multiple
              placeholder="为空表示不限制角色"
            >
              <el-option
                v-for="role in roleList"
                :key="role.id"
                :label="role.name"
                :value="role.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="备注" prop="remark">
            <el-input
              v-model="formData.remark"
              placeholder="请输入备注"
              type="textarea"
            />
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>
    <template v-if="formType !== 'detail'" #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm"
        >确 定</el-button
      >
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { DICT_TYPE, getIntDictOptions, getStrDictOptions } from "@/utils/dict";
import { CommonStatusEnum } from "@/utils/constants";
import * as NoticeApi from "@/api/system/notice";
import * as RoleApi from "@/api/system/role";

defineOptions({ name: "SystemNoticeForm" });

type NoticeFormData = NoticeApi.NoticeVO & {
  deptIds?: number[];
  userIds?: number[];
};

const { t } = useI18n(); // 国际化
const message = useMessage(); // 消息弹窗

const disabled = ref(false); // 表单是否禁用
const dialogVisible = ref(false); // 弹窗的是否展示
const dialogTitle = ref(""); // 弹窗的标题
const formLoading = ref(false); // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref(""); // 表单的类型：create - 新增；update - 修改；detail - 查看
const formData = ref<NoticeFormData>({
  id: undefined,
  title: "",
  type: "announcement",
  content: "",
  status: CommonStatusEnum.ENABLE,
  publisherDept: "",
  level: 0,
  publishedTime: "",
  roleIds: [] as number[],
  deptIds: [] as number[],
  userIds: [] as number[],
  remark: "",
});
const formRules = reactive({
  title: [{ required: true, message: "公告标题不能为空", trigger: "blur" }],
  type: [{ required: true, message: "公告类型不能为空", trigger: "change" }],
  level: [{ required: true, message: "公告级别不能为空", trigger: "change" }],
  status: [{ required: true, message: "状态不能为空", trigger: "change" }],
  content: [{ required: true, message: "公告内容不能为空", trigger: "blur" }],
});
const formRef = ref(); // 表单 Ref
const roleList = ref<RoleApi.RoleVO[]>([]); // 角色列表

/** 打开弹窗 */
const open = async (type: string, id?: number) => {
  disabled.value = type === "detail";
  dialogVisible.value = true;
  dialogTitle.value = t("action." + type);
  formType.value = type;
  resetForm();
  // 修改时，设置数据
  if (id) {
    formLoading.value = true;
    try {
      const notice = await NoticeApi.getNotice(id);
      formData.value = normalizeNoticeFormData(notice);
    } finally {
      formLoading.value = false;
    }
  }
  await loadRoleOptions();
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
    const data = normalizeNoticeFormData(formData.value);
    if (formType.value === "create") {
      await NoticeApi.createNotice(data);
      message.success(t("common.createSuccess"));
    } else if (formType.value === "update") {
      await NoticeApi.updateNotice(data);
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
    title: "",
    type: "announcement",
    content: "",
    status: CommonStatusEnum.ENABLE,
    publisherDept: "",
    level: 0,
    publishedTime: "",
    roleIds: [],
    deptIds: [],
    userIds: [],
    remark: "",
  };
  formRef.value?.resetFields();
};

const loadRoleOptions = async () => {
  roleList.value = await RoleApi.getSimpleRoleList();
};

const normalizeNoticeFormData = (
  notice: Partial<NoticeFormData>,
): NoticeFormData => {
  return {
    id: notice.id,
    title: notice.title ?? "",
    type: notice?.type ?? "announcement",
    content: notice.content ?? "",
    status: notice.status ?? CommonStatusEnum.ENABLE,
    level: notice?.level ?? 0,
    publisherDept: notice?.publisherDept ?? "",
    publishedTime: notice?.publishedTime ?? "",
    topExpireTime: notice.topExpireTime,
    unread: notice.unread,
    topFlag: notice.topFlag,
    roleIds: Array.isArray(notice?.roleIds) ? notice.roleIds : [],
    deptIds: Array.isArray(notice.deptIds) ? notice.deptIds : [],
    userIds: Array.isArray(notice.userIds) ? notice.userIds : [],
    remark: notice.remark ?? "",
    creator: notice.creator,
    createTime: notice.createTime,
  };
};
</script>

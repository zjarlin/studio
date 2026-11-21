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
          <el-form-item label="公告类型" prop="messageType">
            <el-select
              v-model="formData.messageType"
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
              <!-- level 是字符串字典值：后端实体是 String，传数字会被反序列化拒绝 -->
              <el-option
                v-for="item in NOTICE_LEVEL_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="发布状态" prop="publishStatus">
            <el-select
              v-model="formData.publishStatus"
              clearable
              placeholder="请选择发布状态"
            >
              <el-option
                v-for="item in NOTICE_PUBLISH_STATUS_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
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
import { inject } from 'vue'
import type { RoleVO } from '@ui-kit/system-services/system/role'
import { NOTICE_LEVEL_OPTIONS, NOTICE_PUBLISH_STATUS_OPTIONS } from '@ui-kit/system-services/system/notice'
import type { NoticeVO } from '@ui-kit/system-services/system/notice'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { DICT_TYPE, getStrDictOptions, loadDictOptions } from "@ui-kit/host";

const { notice: noticeService, role } = resolveSystemServices(inject)



defineOptions({ name: "SystemNoticeForm" });

type NoticeFormData = NoticeVO;

const { t } = useI18n(); // 国际化
const message = useMessage(); // 消息弹窗

const disabled = ref(false); // 表单是否禁用
const dialogVisible = ref(false); // 弹窗的是否展示
const dialogTitle = ref(""); // 弹窗的标题
const formLoading = ref(false); // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref(""); // 表单的类型：create - 新增；update - 修改；detail - 查看
const defaultNoticeFormData = (): NoticeFormData => ({
  id: undefined,
  title: "",
  // 与后端 system_notice_type 字典一致的字符串值
  messageType: "announcement",
  // 新建默认草稿，发布动作单独触发
  publishStatus: "0",
  content: "",
  publisherDept: "",
  // 与 system_notice_level 字典一致的字符串值
  level: "0",
  publishedTime: "",
  roleIds: [] as number[],
  deptIds: [] as number[],
  userIds: [] as number[],
  remark: "",
});

const formData = ref<NoticeFormData>(defaultNoticeFormData());
const formRules = reactive({
  title: [{ required: true, message: "公告标题不能为空", trigger: "blur" }],
  messageType: [{ required: true, message: "公告类型不能为空", trigger: "change" }],
  level: [{ required: true, message: "公告级别不能为空", trigger: "change" }],
  publishStatus: [{ required: true, message: "发布状态不能为空", trigger: "change" }],
  content: [{ required: true, message: "公告内容不能为空", trigger: "blur" }],
});
const formRef = ref(); // 表单 Ref
const roleList = ref<RoleVO[]>([]); // 角色列表

/** 打开弹窗 */
const open = async (type: string, id?: number) => {
  disabled.value = type === "detail";
  dialogVisible.value = true;
  dialogTitle.value = t("action." + type);
  formType.value = type;
  resetForm();
  // 先在渲染前把字典准备好：渲染期读字典不能反过来触发异步加载，否则 el-select 会无限重渲染
  try {
    await loadDictOptions();
  } catch (error) {
    console.error("字典加载失败，公告表单将显示空选项", error);
  }
  // 修改时，设置数据
  if (id) {
    formLoading.value = true;
    try {
      const notice = await noticeService.getNotice(id);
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
    const data = toSubmitPayload(normalizeNoticeFormData(formData.value));
    if (formType.value === "create") {
      await noticeService.createNotice(data);
      message.success(t("common.createSuccess"));
    } else if (formType.value === "update") {
      await noticeService.updateNotice(data);
      message.success(t("common.updateSuccess"));
    }
    dialogVisible.value = false;
    // 发送操作成功的事件
    emit("success");
  } catch (error: any) {
    // 保存失败必须显式提示，避免用户以为已经保存成功
    message.error(error?.message || "保存失败");
  } finally {
    formLoading.value = false;
  }
};

/** 重置表单 */
const resetForm = () => {
  formData.value = defaultNoticeFormData();
  formRef.value?.resetFields();
};

const loadRoleOptions = async () => {
  roleList.value = await role.getSimpleRoleList();
};

const normalizeNoticeFormData = (
  notice: Partial<NoticeFormData> & { type?: string; status?: string | number },
): NoticeFormData => {
  return {
    id: notice.id,
    title: notice.title ?? "",
    // 兼容历史数据：老记录可能只有 type；新契约统一用 messageType
    messageType: notice.messageType ?? notice.type ?? "announcement",
    publishStatus: normalizePublishStatus(notice.publishStatus ?? notice.status),
    content: notice.content ?? "",
    level: notice.level === undefined || notice.level === null ? "0" : String(notice.level),
    publisherDept: notice.publisherDept ?? "",
    publishedTime: notice.publishedTime ?? "",
    startTime: notice.startTime,
    endTime: notice.endTime,
    roleIds: Array.isArray(notice.roleIds) ? notice.roleIds : [],
    deptIds: Array.isArray(notice.deptIds) ? notice.deptIds : [],
    userIds: Array.isArray(notice.userIds) ? notice.userIds : [],
  };
};

/**
 * 提交前裁剪空值：后端把 publishedTime/startTime/endTime 反序列化为 LocalDateTime，
 * 空字符串会直接 400（Cannot deserialize value of type `java.time.LocalDateTime` from String ""）。
 * 只保留有值的字段，让后端按默认值处理。
 */
const toSubmitPayload = (data: NoticeFormData): NoticeFormData => {
  const payload: NoticeFormData = { ...data };
  for (const key of ["publishedTime", "startTime", "endTime"] as const) {
    const value = payload[key];
    if (value === "" || value === undefined || value === null) {
      delete payload[key];
    }
  }
  return payload;
};

const normalizePublishStatus = (value?: string | number | null): string => {
  if (value === undefined || value === null || value === "") return "0";
  const text = String(value);
  // 历史 common_status 语义：1 开启（已发布）/ 0 关闭（未发布）
  if (text === "1") return "1";
  if (text === "0") return "0";
  return text;
};
</script>

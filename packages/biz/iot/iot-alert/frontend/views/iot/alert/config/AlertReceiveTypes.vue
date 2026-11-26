<script lang="ts" setup>
import { DICT_TYPE, getIntDictOptions } from '@zjarlin/system-dict-ui/dict'
import type { TemplateOption } from '../../../../../shared/index.ts'

/**
 * 接收方式与按类型绑定的通知模板。
 *
 * 从 AlertConfigForm 拆出：复选框字典、短信/邮件/站内信模板三个条件字段
 * 属于同一职责（“这条告警怎么送出去”），表单只负责编排和提交。
 * WebSocket（value=4）不需要模板，命中后只提示已开启实时弹窗。
 */
const props = defineProps<{
  receiveTypes: number[]
  smsTemplateCode?: string
  mailTemplateCode?: string
  notifyTemplateCode?: string
  smsTemplates: TemplateOption[]
  mailTemplates: TemplateOption[]
  notifyTemplates: TemplateOption[]
}>()

const emit = defineEmits<{
  'update:receiveTypes': [value: number[]]
  'update:smsTemplateCode': [value: string | undefined]
  'update:mailTemplateCode': [value: string | undefined]
  'update:notifyTemplateCode': [value: string | undefined]
}>()

const formatTemplateLabel = (template: TemplateOption): string =>
  template.name && template.name !== template.code
    ? `${template.name}（${template.code}）`
    : template.code

const has = (type: number) => props.receiveTypes.includes(type)
</script>

<template>
  <el-form-item label="接收方式" prop="receiveTypes">
    <div class="w-100%">
      <el-checkbox-group
        :model-value="receiveTypes"
        @update:model-value="emit('update:receiveTypes', $event as number[])"
      >
        <el-checkbox
          v-for="dict in getIntDictOptions(DICT_TYPE.IOT_ALERT_RECEIVE_TYPE)"
          :key="dict.value"
          :label="dict.label"
          :value="dict.value"
          border
        />
      </el-checkbox-group>
      <div v-if="has(4)" class="mt-6px text-12px text-gray-500">
        WebSocket 是平台的实时通道：告警触发时向已登录用户的浏览器与桌面端弹窗提醒，不需要配置模板。
      </div>
    </div>
  </el-form-item>

  <el-form-item v-if="has(1)" label="短信模板" prop="smsTemplateCode">
    <el-select
      :model-value="smsTemplateCode"
      class="w-100%"
      clearable
      filterable
      no-data-text="暂无启用的短信模板"
      placeholder="请选择短信模板"
      @update:model-value="emit('update:smsTemplateCode', $event as string | undefined)"
    >
      <el-option
        v-for="template in smsTemplates"
        :key="template.code"
        :label="formatTemplateLabel(template)"
        :value="template.code"
      />
    </el-select>
  </el-form-item>

  <el-form-item v-if="has(2)" label="邮件模板" prop="mailTemplateCode">
    <el-select
      :model-value="mailTemplateCode"
      class="w-100%"
      clearable
      filterable
      no-data-text="暂无启用的邮件模板"
      placeholder="请选择邮件模板"
      @update:model-value="emit('update:mailTemplateCode', $event as string | undefined)"
    >
      <el-option
        v-for="template in mailTemplates"
        :key="template.code"
        :label="formatTemplateLabel(template)"
        :value="template.code"
      />
    </el-select>
  </el-form-item>

  <el-form-item v-if="has(3)" label="站内信模板" prop="notifyTemplateCode">
    <el-select
      :model-value="notifyTemplateCode"
      class="w-100%"
      clearable
      filterable
      no-data-text="暂无启用的站内信模板"
      placeholder="请选择站内信模板"
      @update:model-value="emit('update:notifyTemplateCode', $event as string | undefined)"
    >
      <el-option
        v-for="template in notifyTemplates"
        :key="template.code"
        :label="formatTemplateLabel(template)"
        :value="template.code"
      />
    </el-select>
  </el-form-item>
</template>

<template>
          <div class="rule-action-list">
            <div v-for="(action, index) in actions" :key="action.id" class="rule-action-card">
              <div class="rule-action-card__header">
                <div>
                  <span class="font-600">{{ actionDefinition(action.action)?.name ?? action.action }}</span>
                  <el-tag v-if="actionDefinition(action.action)?.highRisk" type="danger" size="small" class="ml-8px">
                    高风险
                  </el-tag>
                </div>
                <el-button text type="danger" :disabled="actions.length <= 1" @click="removeAction(index)">
                  <Icon icon="ep:delete" />
                </el-button>
              </div>
              <div class="rule-grid rule-grid--3">
                <el-form-item label="动作 ID">
                  <el-input v-model="action.id" placeholder="例如 idle_alarm" />
                </el-form-item>
                <el-form-item label="动作类型">
                  <el-select v-model="action.action" class="w-full" @change="configureRepeat(action)">
                    <el-option
                      v-for="definition in definitions"
                      :key="definition.type"
                      :label="definition.name"
                      :value="definition.type"
                    />
                  </el-select>
                </el-form-item>
                <el-form-item label="依赖动作">
                  <el-select v-model="action.dependsOn" clearable class="w-full">
                    <el-option
                      v-for="candidate in actions.slice(0, index)"
                      :key="candidate.id"
                      :label="candidate.id"
                      :value="candidate.id"
                    />
                  </el-select>
                </el-form-item>
              </div>
              <el-form-item label="消息模板">
                <el-input
                  v-model="action.params.messageTemplate"
                  type="textarea"
                  :rows="2"
                  placeholder="支持 ${matchedCount}、${totalCount}、${windowHours}"
                />
              </el-form-item>
              <template v-if="actionDefinition(action.action)?.supportsRepeat && action.repeat">
                <el-divider content-position="left">重复提醒</el-divider>
                <div class="rule-grid rule-grid--4">
                  <el-form-item label="次数上限">
                    <el-input-number
                      v-model="action.repeat!.total"
                      :min="1"
                      :max="100"
                      controls-position="right"
                      placeholder="不限"
                    />
                  </el-form-item>
                  <el-form-item label="关闭后间隔">
                    <el-input v-model="action.repeat!.delay" placeholder="PT5M" />
                  </el-form-item>
                  <el-form-item label="计数范围">
                    <el-select v-model="action.repeat!.counterScope" class="w-full">
                      <el-option label="按接收人" value="RECIPIENT" />
                      <el-option label="按终端" value="TERMINAL" />
                      <el-option label="按页面" value="PAGE" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="停止条件">
                    <el-select v-model="action.repeat!.stopOn" multiple collapse-tags class="w-full">
                      <el-option label="条件恢复" value="RECOVERED" />
                      <el-option label="已处理" value="PROCESSED" />
                      <el-option label="规则停用" value="RULE_DISABLED" />
                      <el-option label="对象删除" value="OBJECT_DELETED" />
                    </el-select>
                  </el-form-item>
                </div>
              </template>
            </div>
          </div>
          <el-button plain type="primary" @click="addAction">
            <Icon icon="ep:plus" class="mr-4px" />添加动作
          </el-button>
</template>
<script setup lang="ts">
import type { RuleActionDsl, RuleActionDefinition } from '@iot/api/iot/rule/engine'
import { defaultAction } from './rule-defaults.mjs'
const actions = defineModel<RuleActionDsl[]>({ required: true })
const props = defineProps<{ definitions: RuleActionDefinition[] }>()
const actionDefinition = (type: string) => props.definitions.find((item) => item.type === type)
const addAction = () => actions.value.push(defaultAction(`action_${actions.value.length + 1}`))
const removeAction = (index: number) => actions.value.splice(index, 1)
const configureRepeat = (action: RuleActionDsl) => {
  if (actionDefinition(action.action)?.supportsRepeat) {
    action.repeat ??= defaultAction('show_popup').repeat
  } else {
    delete action.repeat
  }
}
</script>
<style scoped src="./rule-form.css"></style>

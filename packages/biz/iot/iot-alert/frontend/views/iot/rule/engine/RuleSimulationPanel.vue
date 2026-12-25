<template>
          <div class="rule-simulation-bar flex items-center justify-between gap-[12px] max-bp-761:items-stretch max-bp-761:flex-col">
            <UiDatePicker
              v-model="simulationRange"
              type="datetimerange"
              value-format="YYYY-MM-DDTHH:mm:ssZ"
              range-separator="至"
              start-placeholder="开始时间"
              end-placeholder="结束时间"
            />
            <UiButton :loading="validating" type="primary" plain @click="emit('validate')">
              <Icon icon="ep:circle-check" class="mr-4px" />校验 DSL
            </UiButton>
            <UiButton :loading="simulating" type="primary" @click="emit('simulate')">
              <Icon icon="ep:video-play" class="mr-4px" />历史模拟
            </UiButton>
          </div>

          <UiAlert
            v-if="validation"
            :type="validation.valid ? 'success' : 'error'"
            :closable="false"
            show-icon
            class="mb-16px"
          >
            <template #title>{{ validation.valid ? 'DSL 校验通过' : 'DSL 校验失败' }}</template>
            <template #default>
              <div v-if="validation.queryPlan" class="rule-plan-summary mb-[6px]">
                预计扫描 {{ validation.queryPlan.estimatedObjects }} 个对象，时序点
                {{ validation.queryPlan.estimatedTelemetryPoints }} 个，成本 {{ validation.queryPlan.estimatedCost }}
              </div>
              <div v-for="issue in validation.issues" :key="issue.code + issue.path" class="mt-4px">
                {{ issue.path ? `${issue.path}: ` : '' }}{{ issue.message }}
              </div>
            </template>
          </UiAlert>

          <UiCard v-if="simulation" shadow="never" class="rule-simulation-card rounded-[6px]">
            <div class="rule-grid rule-grid--4 grid gap-[16px] grid-cols-[repeat(4,minmax(0,1fr))] max-bp-1101:grid-cols-[repeat(2,minmax(0,1fr))] max-bp-761:grid-cols-[minmax(0,1fr)]">
              <div><div class="rule-muted text-muted text-[12px] leading-[20px]">评估对象</div><div class="rule-metric mt-[4px] text-[20px] font-600">{{ simulation.evaluatedObjects }}</div></div>
              <div><div class="rule-muted text-muted text-[12px] leading-[20px]">命中对象</div><div class="rule-metric mt-[4px] text-[20px] font-600">{{ simulation.matchedObjects }}</div></div>
              <div><div class="rule-muted text-muted text-[12px] leading-[20px]">时序读取</div><div class="rule-metric mt-[4px] text-[20px] font-600">{{ simulation.estimatedTelemetryPoints }}</div></div>
              <div><div class="rule-muted text-muted text-[12px] leading-[20px]">耗时</div><div class="rule-metric mt-[4px] text-[20px] font-600">{{ simulation.durationMillis }} ms</div></div>
            </div>
            <UiTable :data="simulation.evidence" max-height="360" class="mt-16px">
              <UiTableColumn prop="rootObjectName" label="业务对象" min-width="180" />
              <UiTableColumn label="结果" width="90">
                <template #default="{ row }">
                  <UiTag :type="row.matched ? 'success' : 'info'">{{ row.matched ? '命中' : '未命中' }}</UiTag>
                </template>
              </UiTableColumn>
              <UiTableColumn prop="reason" label="判断依据" min-width="280" />
            </UiTable>
          </UiCard>
</template>
<script setup lang="ts">
import { UiDatePicker, UiButton, UiAlert, UiCard, UiTable, UiTableColumn, UiTag } from '@zjarlin/ui-overlay'
import type { RuleCompileResult, RuleSimulation } from '../../../../../shared/index.ts'
const simulationRange = defineModel<[string, string]>({ required: true })
defineProps<{ validation?: RuleCompileResult; simulation?: RuleSimulation; validating: boolean; simulating: boolean }>()
const emit = defineEmits<{ validate: []; simulate: [] }>()
</script>

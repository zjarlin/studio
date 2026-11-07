<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  ARCHITECTURES,
  REFERENCE_CONFIGS,
  SOFTWARE_MATRIX,
  assessConfig,
  recommendConfig,
  referenceSummary,
  supportedSystems,
  validateDeployment
} from './system-environment.mjs'

const { t } = useI18n()

// 部署校验
const arch = ref('X86')
const cpu = ref('Intel')
const system = ref('银河麒麟')

const cpus = computed(() => SOFTWARE_MATRIX.find((entry) => entry.arch === arch.value)?.cpus.flatMap((item) => item.cpu) ?? [])
const systems = computed(() => {
  try {
    return supportedSystems(arch.value, cpu.value)
  } catch {
    return []
  }
})
const deployment = computed(() => validateDeployment(arch.value, cpu.value, system.value))

function pickArch(value: string) {
  arch.value = value
  const list = SOFTWARE_MATRIX.find((entry) => entry.arch === value)?.cpus.flatMap((item) => item.cpu) ?? []
  cpu.value = list[0] ?? ''
  system.value = systems.value[0] ?? ''
}

function pickCpu(value: string) {
  cpu.value = value
  system.value = systems.value[0] ?? ''
}

// 硬件参考配置
const points = ref(150000)
const actual = ref({ cpuCores: 2, memoryGb: 4, diskTb: 1, bits: '32/64 位' })
const reference = computed(() => recommendConfig(points.value))
const assessment = computed(() => assessConfig(points.value, actual.value))
const summary = referenceSummary()
</script>

<template>
  <div class="system-environment">
    <div class="panel">
      <div class="panel-head">{{ t('scada.envMatrix') }}</div>
      <div class="field"><span>{{ t('scada.envArch') }}</span>
        <el-select v-model="arch" size="small" @change="pickArch"><el-option v-for="value in ARCHITECTURES" :key="value" :value="value" :label="value" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.envCpu') }}</span>
        <el-select v-model="cpu" size="small" @change="pickCpu"><el-option v-for="value in cpus" :key="value" :value="value" :label="value" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.envSystem') }}</span>
        <el-select v-model="system" size="small"><el-option v-for="value in systems" :key="value" :value="value" :label="value" /></el-select>
      </div>
      <el-alert
        :title="deployment.supported ? t('scada.envSupported') : t('scada.envUnsupported')"
        :type="deployment.supported ? 'success' : 'error'"
        :closable="false"
        show-icon
      />
      <div class="subhead">{{ t('scada.envSoftware') }}</div>
      <el-table :data="SOFTWARE_MATRIX.flatMap((entry) => entry.cpus.map((item) => ({ arch: entry.arch, cpu: item.cpu.join('/'), systems: item.systems.join('、') })))" size="small" max-height="240">
        <el-table-column prop="arch" :label="t('scada.envArch')" width="100" />
        <el-table-column prop="cpu" :label="t('scada.envCpu')" width="120" />
        <el-table-column prop="systems" :label="t('scada.envSystem')" />
      </el-table>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.envReference') }}</div>
      <div class="field"><span>{{ t('scada.envPoints') }}</span><el-input-number v-model="points" :min="0" :step="10000" size="small" /></div>
      <el-descriptions :column="1" border size="small">
        <el-descriptions-item :label="t('scada.envBits')">{{ reference.bits }}</el-descriptions-item>
        <el-descriptions-item :label="t('scada.envCpuCores')">{{ reference.cpuCores }} × {{ reference.cpuGhz }}GHz</el-descriptions-item>
        <el-descriptions-item :label="t('scada.envMemory')">{{ reference.memoryGb }} GB</el-descriptions-item>
        <el-descriptions-item :label="t('scada.envDisk')">{{ reference.diskTb }} TB</el-descriptions-item>
        <el-descriptions-item :label="t('scada.envNetwork')">{{ reference.network }}</el-descriptions-item>
      </el-descriptions>
      <el-alert v-if="reference.note" :title="reference.note" type="warning" :closable="false" show-icon class="alert" />
      <div class="stat">
        <span>{{ t('scada.envTiers') }}：{{ summary.tiers }}</span>
        <span>{{ t('scada.envMaxPoints') }}：{{ summary.maxPoints }}</span>
      </div>
      <el-table :data="REFERENCE_CONFIGS" size="small" max-height="200" class="table">
        <el-table-column prop="points" :label="t('scada.envPoints')" width="100" />
        <el-table-column prop="bits" :label="t('scada.envBits')" width="90" />
        <el-table-column prop="cpuCores" :label="t('scada.envCpuCores')" width="80" />
        <el-table-column prop="memoryGb" :label="t('scada.envMemory')" width="80" />
        <el-table-column prop="diskTb" :label="t('scada.envDisk')" />
      </el-table>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.envAssess') }}</div>
      <div class="field"><span>{{ t('scada.envBits') }}</span>
        <el-select v-model="actual.bits" size="small"><el-option value="32/64 位" :label="'32/64 位'" /><el-option value="64 位" :label="'64 位'" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.envCpuCores') }}</span><el-input-number v-model="actual.cpuCores" :min="1" :max="128" size="small" /></div>
      <div class="field"><span>{{ t('scada.envMemory') }}</span><el-input-number v-model="actual.memoryGb" :min="1" :max="1024" size="small" /></div>
      <div class="field"><span>{{ t('scada.envDisk') }}</span><el-input-number v-model="actual.diskTb" :min="1" :max="128" size="small" /></div>
      <el-alert
        :title="assessment.meets ? t('scada.envMeets') : t('scada.envNotMeets')"
        :type="assessment.meets ? 'success' : 'warning'"
        :closable="false"
        show-icon
      />
      <el-table :data="assessment.checks" size="small" class="table">
        <el-table-column prop="field" :label="t('scada.statKind')" width="120" />
        <el-table-column prop="required" :label="t('scada.envRequired')" width="100" />
        <el-table-column prop="actual" :label="t('scada.envActual')" width="100" />
        <el-table-column :label="t('scada.envMeetsShort')">
          <template #default="{ row }">
            <el-tag size="small" :type="row.meets ? 'success' : 'danger'">{{ row.meets ? '✓' : '✗' }}</el-tag>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<style scoped>
.system-environment {
  display: grid;
  grid-template-columns: 1.2fr 1fr 1fr;
  gap: 16px;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
}
.panel-head {
  font-weight: 600;
  margin-bottom: 8px;
}
.subhead {
  margin: 10px 0 6px;
  font-weight: 500;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 60px;
  color: var(--el-text-color-secondary);
}
.stat {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-top: 8px;
}
.table {
  margin-top: 8px;
}
.alert {
  margin-top: 8px;
}
</style>

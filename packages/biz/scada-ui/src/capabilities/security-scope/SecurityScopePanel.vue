<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  SECURITY_ACTIONS,
  SECURITY_SCOPES,
  authorize,
  createAuditChain,
  sign,
  signatureChallenge,
  validateRules,
  verifyAuditChain,
  verifySignature
} from './security-scope.mjs'

const { t } = useI18n()

interface RuleRow {
  role: string
  scope: string
  action: string
  target: string
}

const rules = ref<RuleRow[]>([
  { role: 'operator', scope: 'POINT', action: 'write', target: 'P101' },
  { role: 'supervisor', scope: 'ESIGNATURE', action: 'sign', target: 'P101' }
])

const ruleScopeOptions = [{ value: '', label: '*' }, ...Object.values(SECURITY_SCOPES).map((value) => ({ value, label: value }))]
const ruleActionOptions = [{ value: '', label: '*' }, ...SECURITY_ACTIONS.map((value) => ({ value, label: value }))]

const scenario = ref({
  userName: 'sup1',
  roles: 'supervisor',
  scope: SECURITY_SCOPES.POINT,
  action: 'write',
  target: 'P101',
  reason: '安全联锁解除后写入实际值'
})

const decision = computed(() => {
  try {
    return authorize(
      normalizeRules(),
      { name: scenario.value.userName, roles: splitList(scenario.value.roles) },
      { scope: scenario.value.scope, action: scenario.value.action, target: scenario.value.target || null }
    )
  } catch (cause) {
    return { allowed: false, reason: cause instanceof Error ? cause.message : String(cause), matchedRule: null }
  }
})

function normalizeRules() {
  return validateRules(
    rules.value.map((row) => ({
      role: row.role,
      scope: row.scope || null,
      action: row.action || null,
      target: row.target || null
    }))
  )
}

function splitList(text: string) {
  return String(text ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

const challenge = computed(() =>
  signatureChallenge({
    scope: scenario.value.scope,
    target: scenario.value.target,
    action: scenario.value.action,
    reason: scenario.value.reason
  })
)

const signatureResult = computed(() =>
  sign(challenge.value, { user: scenario.value.userName, challenge: challenge.value }, {
    roles: splitList(scenario.value.roles),
    rules: normalizeRules(),
    now: Date.now()
  })
)

const verified = computed(() =>
  verifySignature(signatureResult.value.signature, {
    scope: scenario.value.scope,
    target: scenario.value.target,
    action: scenario.value.action,
    reason: scenario.value.reason
  })
)

// 审计链：把当前判定与签名结果留痕，并现场校验链完整性。
const auditChain = createAuditChain()
const auditRecords = ref<ReturnType<typeof auditChain.records>>([])
const auditValid = ref(true)

function appendAudit() {
  auditChain.append({
    at: new Date().toISOString(),
    user: scenario.value.userName,
    action: `${scenario.value.scope}.${scenario.value.action}`,
    scope: scenario.value.scope,
    target: scenario.value.target,
    detail: { signature: signatureResult.value.signature?.digest ?? null, allowed: decision.value.allowed }
  })
  auditRecords.value = auditChain.records()
  auditValid.value = verifyAuditChain(auditRecords.value).valid
}

function tamperFirst() {
  if (auditRecords.value.length === 0) return
  const mutated = auditRecords.value.map((record, index) => (index === 0 ? { ...record, action: 'tampered' } : record))
  auditValid.value = verifyAuditChain(mutated).valid
}
</script>

<template>
  <div class="security-scope">
    <div class="panel">
      <div class="panel-head">{{ t('scada.securityRules') }}</div>
      <el-table :data="rules" size="small">
        <el-table-column :label="t('scada.securityRole')">
          <template #default="{ row }"><el-input v-model="row.role" size="small" /></template>
        </el-table-column>
        <el-table-column :label="t('scada.securityScope')">
          <template #default="{ row }">
            <el-select v-model="row.scope" size="small"><el-option v-for="option in ruleScopeOptions" :key="option.value" :value="option.value" :label="option.label" /></el-select>
          </template>
        </el-table-column>
        <el-table-column :label="t('scada.securityAction')">
          <template #default="{ row }">
            <el-select v-model="row.action" size="small"><el-option v-for="option in ruleActionOptions" :key="option.value" :value="option.value" :label="option.label" /></el-select>
          </template>
        </el-table-column>
        <el-table-column :label="t('scada.securityTarget')">
          <template #default="{ row }"><el-input v-model="row.target" size="small" :placeholder="t('scada.securityAny')" /></template>
        </el-table-column>
      </el-table>
      <el-button size="small" class="add" @click="rules.push({ role: '', scope: '', action: '', target: '' })">{{ t('scada.securityAddRule') }}</el-button>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.securityCheck') }}</div>
      <div class="field"><span>{{ t('scada.securityUser') }}</span><el-input v-model="scenario.userName" size="small" /></div>
      <div class="field"><span>{{ t('scada.securityRoles') }}</span><el-input v-model="scenario.roles" size="small" placeholder="operator, supervisor" /></div>
      <div class="field"><span>{{ t('scada.securityScope') }}</span>
        <el-select v-model="scenario.scope" size="small"><el-option v-for="value in Object.values(SECURITY_SCOPES)" :key="value" :value="value" :label="value" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.securityAction') }}</span>
        <el-select v-model="scenario.action" size="small"><el-option v-for="value in SECURITY_ACTIONS" :key="value" :value="value" :label="value" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.securityTarget') }}</span><el-input v-model="scenario.target" size="small" /></div>
      <el-alert
        :title="decision.allowed ? t('scada.securityAllowed') : `${t('scada.securityDenied')}：${decision.reason}`"
        :type="decision.allowed ? 'success' : 'error'"
        :closable="false"
        show-icon
      />

      <div class="subhead">{{ t('scada.securitySignature') }}</div>
      <div class="field"><span>{{ t('scada.securityReason') }}</span><el-input v-model="scenario.reason" size="small" /></div>
      <el-alert
        :title="signatureResult.ok ? t('scada.securitySigned') : `${t('scada.securitySignFailed')}：${signatureResult.reason}`"
        :type="signatureResult.ok ? 'success' : 'warning'"
        :closable="false"
        show-icon
      />
      <div v-if="signatureResult.signature" class="mono digest">digest={{ signatureResult.signature.digest }} · {{ t('scada.securityVerify') }}={{ verified.valid ? '✓' : '✗' }}</div>

      <div class="subhead">{{ t('scada.securityAudit') }}</div>
      <div class="row">
        <el-button size="small" @click="appendAudit">{{ t('scada.securityAuditAppend') }}</el-button>
        <el-button size="small" @click="tamperFirst">{{ t('scada.securityAuditTamper') }}</el-button>
        <el-tag size="small" :type="auditValid ? 'success' : 'danger'">{{ auditValid ? t('scada.securityAuditIntact') : t('scada.securityAuditBroken') }}</el-tag>
      </div>
      <div v-for="record in auditRecords" :key="record.seq" class="mono audit-line">
        #{{ record.seq }} {{ record.action }} {{ record.target }} → {{ record.hash }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.security-scope {
  display: grid;
  grid-template-columns: 1fr 1fr;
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
.add {
  margin-top: 8px;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 84px;
  color: var(--el-text-color-secondary);
}
.subhead {
  margin: 10px 0 6px;
  font-weight: 500;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.mono {
  font-family: monospace;
}
.digest {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.audit-line {
  font-size: 12px;
  padding: 2px 0;
}
</style>

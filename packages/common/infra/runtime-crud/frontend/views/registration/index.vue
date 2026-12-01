<template>
    <ContentWrap v-meta:id="'runtime-registration'"
        v-meta="{ parentName: '基础设施', parent: '/infra', name: '数据表登记' }">
        <el-alert v-if="state.error" :title="state.error" type="error" :closable="false" show-icon />
        <el-alert :title="t('registrationHint')" type="info" :closable="false" class="runtime-registration__hint" />

        <el-table v-loading="state.loading" :data="state.tables" row-key="table" highlight-current-row
            :current-row-key="state.table" class="runtime-registration__tables" @current-change="pick">
            <el-table-column prop="table" :label="t('table')" min-width="240" />
            <el-table-column prop="columnCount" :label="t('columnCount')" width="90" align="right" />
            <el-table-column prop="keyColumn" :label="t('keyColumn')" width="140" />
            <el-table-column :label="t('registrable')" width="120">
                <template #default="{ row }">
                    <!-- 已登记 / 可登记 / 不能登记是三个互斥状态：`reason` 只在不能登记时出现，
                         而它**就是**草案里那条 error 的原文 —— 清单与草案共用一份判据。 -->
                    <el-tag v-if="row.registered" type="success" size="small">{{ t('registered') }}</el-tag>
                    <el-tag v-else-if="row.registrable" type="info" size="small">{{ t('registrable') }}</el-tag>
                    <el-tooltip v-else :content="row.reason" placement="top">
                        <el-tag type="danger" size="small">{{ t('notRegistrable') }}</el-tag>
                    </el-tooltip>
                </template>
            </el-table-column>
            <el-table-column :label="t('code')" min-width="200">
                <template #default="{ row }">
                    <span v-if="row.registered">{{ row.code }}</span>
                    <span v-else class="runtime-registration__muted">—</span>
                </template>
            </el-table-column>
        </el-table>

        <section v-if="state.table" v-loading="state.draftLoading" class="runtime-registration__draft">
            <el-alert v-if="state.draftError" :title="state.draftError" type="error" :closable="false" show-icon />
            <template v-if="state.draft">
                <el-alert v-for="problem in state.draft.problems" :key="problem.code + (problem.column ?? '')"
                    :title="problem.message" :type="problem.severity === 'error' ? 'error' : problem.severity === 'warning' ? 'warning' : 'info'"
                    :closable="false" show-icon class="runtime-registration__problem" />

                <el-form label-position="top" class="runtime-registration__form">
                    <el-form-item :label="t('code')" required>
                        <el-input v-model="state.code" style="max-width: 320px" />
                    </el-form-item>
                    <el-form-item v-if="state.draft.excluded.length" :label="t('excluded')">
                        <el-tag v-for="column in state.draft.excluded" :key="column" size="small" class="runtime-registration__excluded">
                            {{ column }}
                        </el-tag>
                    </el-form-item>
                </el-form>

                <el-collapse>
                    <el-collapse-item :title="t('definition')" name="definition">
                        <pre class="runtime-registration__json">{{ definitionText }}</pre>
                    </el-collapse-item>
                </el-collapse>

                <div class="runtime-registration__actions">
                    <el-button type="primary" :loading="state.registering" :disabled="!canSubmit"
                        @click="submit">{{ t('register') }}</el-button>
                    <el-button v-if="registeredCode" :loading="state.registering" @click="revoke">
                        {{ t('unregister') }}
                    </el-button>
                </div>
            </template>
        </section>
    </ContentWrap>
</template>
<script setup lang="ts">
import ContentWrap from '@zjarlin/ui-kit/components/high-level/content-wrap/ContentWrap.vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { messages } from '../../messages.ts'
import {
    createRegistrationController, definitionOf, initialRegistrationState,
} from '../../registration-controller.mjs'
import { useRuntimeRegistrationService } from '../../service-registration.ts'

defineOptions({ name: 'RuntimeRegistration' })
const { t } = useI18n({ useScope: 'local', messages })
const service = useRuntimeRegistrationService()
const state = reactive(initialRegistrationState())
const controller = createRegistrationController(service, state, {
    failed: t('failed'), conflict: t('conflict'), codeRequired: t('codeRequired'),
})

/**
 * 表单里那份定义（用户看到的就是将要提交的那一份）。
 *
 * 不是「把草案原样展开」：`definitionOf()` 会把编码换成本次输入的那个 ——
 * 与 `submit()` 用的是**同一个函数**，所以页面上显示的和真提交的不可能分叉。
 */
const definitionText = computed(() => JSON.stringify(definitionOf(state.draft, state.code), null, 2))

/** 已登记的编码：有它才给「撤销」按钮（撤销的对象是登记，不是这张表）。 */
const currentRow = computed(() => state.tables.find((row) => row.table === state.table))
const registeredCode = computed(() => currentRow.value?.registered === true ? currentRow.value.code : undefined)

/**
 * 能不能提交。
 *
 * 只看两件事：草案里没有 `error`，以及编码非空。**不**重复判「表名是否合法」——
 * 那是服务端的事，前端的第二份判据一旦更严，用户会撞上「页面填不进去、curl 可以」。
 */
const canSubmit = computed(() =>
    state.draft !== null
    && !state.draft.problems.some((problem) => problem.severity === 'error')
    && state.code.trim().length > 0)

const pick = (row) => { if (row?.table) void controller.selectTable(row.table) }

async function submit() {
    // 已登记的资源不能用 `create` 再落一次（主键冲突）—— 先问清楚是「换编码」还是「撤销后重登」。
    if (currentRow.value?.registered === true) {
        try {
            await ElMessageBox.confirm(t('confirmUnregister'), t('confirm'), {
                type: 'warning', confirmButtonText: t('confirm'), cancelButtonText: t('cancel'),
            })
        } catch { return }
        const removed = await controller.unregister(currentRow.value.code)
        if (!removed) return
        ElMessage.success(t('unregistered_done'))
    }
    const ok = await controller.register()
    if (ok) ElMessage.success(t('registered_done'))
}

async function revoke() {
    const code = registeredCode.value
    if (code === undefined) return
    try {
        await ElMessageBox.confirm(t('confirmUnregister'), t('confirm'), {
            type: 'warning', confirmButtonText: t('confirm'), cancelButtonText: t('cancel'),
        })
    } catch { return }
    if (await controller.unregister(code)) ElMessage.success(t('unregistered_done'))
}

onMounted(() => { void controller.loadTables() })
</script>
<style scoped>
.runtime-registration__hint { margin-bottom: 12px; }
.runtime-registration__tables { cursor: pointer; }
.runtime-registration__draft { margin-top: 20px; }
.runtime-registration__problem { margin-bottom: 8px; }
.runtime-registration__form { margin-top: 12px; }
.runtime-registration__excluded { margin-right: 6px; }
.runtime-registration__json { max-height: 420px; overflow: auto; margin: 0; font-size: 12px; line-height: 1.6; }
.runtime-registration__actions { margin-top: 16px; display: flex; gap: 8px; }
.runtime-registration__muted { color: var(--el-text-color-placeholder); }
</style>

<template>
    <ContentWrap v-meta="{ parentName: '基础设施', parent: '/infra', name: 'SQL 工作台' }">
        <div class="wb">
            <!-- 左：数据表 + 列 -->
            <aside class="wb__side">
                <div class="wb__side-head">
                    <UiInput v-model="tableFilter" :placeholder="t('filterTables')" size="small" clearable />
                    <UiButton size="small" :loading="loadingTables" :disabled="!canRead" @click="loadTables">
                        {{ t('refreshTables') }}
                    </UiButton>
                </div>
                <div v-loading="loadingTables" class="wb__side-body">
                    <UiEmpty v-if="!canRead" :description="t('tablesDenied')" :image-size="60" />
                    <UiEmpty v-else-if="tables.length === 0 && !loadingTables"
                        :description="tablesError || t('tablesEmpty')" :image-size="60" />
                    <template v-else>
                        <ul class="wb__tables">
                            <li v-for="entry in visibleTables" :key="entry.table"
                                :class="['wb__table', { 'wb__table--active': entry.table === activeTable }]"
                                :title="entry.table" @click="openTable(entry.table)">
                                <span class="wb__table-name">{{ entry.table }}</span>
                                <!-- 主键名可以很长（`device_node_id` / `installed_rank`），而左栏只有
                                     320px；tooltip 兜住被截断的全文，否则用户只能看见半个名字。 -->
                                <UiTooltip v-if="entry.primaryKey" :content="entry.primaryKey"
                                    placement="top" :show-after="400">
                                    <UiTag size="small" type="info" class="wb__table-key">
                                        {{ entry.primaryKey }}
                                    </UiTag>
                                </UiTooltip>
                                <span class="wb__table-count">{{ entry.columnCount }}</span>
                            </li>
                        </ul>
                    </template>
                    <div v-if="activeTable" class="wb__columns">
                        <div class="wb__columns-head">
                            <!-- 表名可以很长（`iot_aggregate_collection_state`），左栏只有 320px：
                                 标题单列让位给按钮，超长用省略号 + tooltip，不折行。折行会把
                                 「列 · 表名」挤成两行，看起来像另一个区块（实测截图）。 -->
                            <UiTooltip :content="activeTable" placement="top" :show-after="400">
                                <span class="wb__section-title wb__columns-title">
                                    {{ t('panelColumns') }} · {{ activeTable }}
                                </span>
                            </UiTooltip>
                            <UiButton link size="small" type="primary" class="wb__columns-action"
                                @click="insertTableName(activeTable)">
                                {{ t('insertTableName') }}
                            </UiButton>
                        </div>
                        <UiTable :data="columns" size="small" :empty-text="t('loadFailed')" max-height="320">
                            <UiTableColumn :label="t('columnName')" prop="name" min-width="110">
                                <template #default="{ row }">
                                    <!-- 长列名（`configuration_revision`）在 110px 的列宽里必须
                                         出省略号：`el-table` 的 `text-overflow` 只作用于**直接**
                                         文本，包一层 `inline-flex` 就失效了，于是名字被硬切
                                         （实测截图里是 `configuration_revi`）。 -->
                                    <span class="wb__col-name" :title="row.name">
                                        <Icon v-if="row.primaryKey" icon="ep:key" class="wb__col-key" />
                                        <span class="wb__col-text">{{ row.name }}</span>
                                    </span>
                                </template>
                            </UiTableColumn>
                            <UiTableColumn :label="t('columnType')" prop="dataType" min-width="90" />
                            <UiTableColumn :label="t('columnNullable')" width="64" align="center">
                                <template #default="{ row }">{{ row.nullable ? t('yes') : t('no') }}</template>
                            </UiTableColumn>
                            <UiTableColumn :label="t('columnDefault')" min-width="90">
                                <template #default="{ row }">
                                    <span v-if="row.default === null" class="wb__muted">—</span>
                                    <span v-else class="wb__mono">{{ row.default }}</span>
                                </template>
                            </UiTableColumn>
                        </UiTable>
                    </div>
                </div>
            </aside>
            <!-- 右：编辑器 + 结果 -->
            <section class="wb__main">
                <div class="wb__toolbar">
                    <UiButton type="primary" :loading="running" :disabled="!canRead" @click="submit">
                        {{ running ? t('running') : t('run') }}
                    </UiButton>
                    <UiButton :disabled="running" @click="clearEditor">{{ t('clear') }}</UiButton>
                    <UiPopover placement="bottom-start" :width="420" trigger="click" :visible="historyOpen"
                        @update:visible="historyOpen = $event">
                        <template #reference>
                            <UiButton :disabled="history.length === 0">{{ t('history') }}</UiButton>
                        </template>
                        <div class="wb__history">
                            <div class="wb__history-head">
                                <span class="wb__section-title">{{ t('history') }}</span>
                                <UiButton link size="small" type="danger" @click="clearHistory">
                                    {{ t('historyClear') }}
                                </UiButton>
                            </div>
                            <UiEmpty v-if="history.length === 0" :description="t('historyEmpty')"
                                :image-size="48" />
                            <ul v-else class="wb__history-list">
                                <li v-for="(entry, index) in history" :key="index" class="wb__history-item"
                                    :title="t('historyLoad')" @click="loadHistory(entry)">
                                    <code class="wb__history-sql">{{ entry.sql }}</code>
                                </li>
                            </ul>
                        </div>
                    </UiPopover>
                    <span class="wb__spacer" />
                    <UiTooltip :content="t('limitHint', { max: bounds.maxLimit, default: bounds.defaultLimit })"
                        placement="bottom">
                        <div class="wb__limit">
                            <span class="wb__muted">{{ t('limitLabel') }}</span>
                            <UiInput v-model="limitText" size="small" class="wb__limit-input"
                                :class="{ 'is-error': !limitState.valid }" />
                        </div>
                    </UiTooltip>
                    <UiTag size="small" :type="canDdl ? 'danger' : canWrite ? 'warning' : 'success'">
                        {{ canDdl ? t('ddlAllowed') : canWrite ? t('writeAllowed') : t('readOnly') }}
                    </UiTag>
                    <UiTag v-if="health" size="small" type="info">{{ health.dialect }}</UiTag>
                </div>
                <div v-if="!canRead" class="wb__gate">
                    <UiAlert :title="t('noPermission')" type="warning" :closable="false" show-icon>
                        <p class="wb__gate-hint">{{ t('noPermissionHint') }}</p>
                    </UiAlert>
                </div>
                <div ref="editorHost" class="wb__editor" :class="{ 'wb__editor--plain': !editorReady }">
                    <div v-if="!editorReady && !editorError" class="wb__editor-fallback">
                        <UiInput v-model="sqlText" type="textarea" :rows="8"
                            :placeholder="t('editorPlaceholder')" class="wb__textarea" />
                    </div>
                    <UiAlert v-else-if="editorError" :title="t('editorLoadFailed', { reason: editorError })"
                        type="info" :closable="false" class="wb__editor-error" />
                </div>
                <div class="wb__result">
                    <div class="wb__result-head">
                        <span class="wb__section-title">{{ t('result') }}</span>
                        <template v-if="result">
                            <UiTag size="small" type="info">{{ t('resultColumns', { count: result.columns.length }) }}</UiTag>
                            <UiTag size="small" type="info">{{ t('resultRows', { rowCount: result.rowCount }) }}</UiTag>
                            <UiTag v-if="result.affectedRows > 0 && result.columns.length === 0" size="small" type="warning">
                                {{ t('resultAffected', { affected: result.affectedRows }) }}
                            </UiTag>
                            <UiTag size="small">{{ t('resultElapsed', { elapsed: result.elapsedMs }) }}</UiTag>
                            <UiTag v-if="result.truncated" size="small" type="warning">
                                {{ t('resultTruncated', { limit: result.rows.length }) }}
                            </UiTag>
                        </template>
                        <span class="wb__spacer" />
                        <UiButton v-if="result?.executedSql" link size="small" @click="executedOpen = !executedOpen">
                            {{ t('executedSql') }}
                        </UiButton>
                    </div>
                    <UiCollapseTransition>
                        <pre v-show="executedOpen && result?.executedSql" class="wb__executed">{{ result?.executedSql }}</pre>
                    </UiCollapseTransition>
                    <!--
                        失败面板：**不复用** el-alert 的 title 走 useNotification()。
                        判据拒绝的 hint 是唯一能解释「为什么不让跑」的东西，驱动错误的原文是
                        唯一能拿去搜的东西 —— 两者都必须留在页面上，不能只弹一下就消失。
                    -->
                    <div v-if="result?.failure" class="wb__failure"
                        :class="result.failure.kind === 'rejected' ? 'wb__failure--rejected' : 'wb__failure--database'">
                        <div class="wb__failure-kind">
                            {{ result.failure.kind === 'rejected' ? t('failureKindRejected') : t('failureKindDatabase') }}
                        </div>
                        <div class="wb__failure-title">
                            {{ result.failure.kind === 'rejected' ? t('rejectedTitle') : t('databaseTitle') }}
                        </div>
                        <pre class="wb__failure-message">{{ result.failure.message }}</pre>
                        <template v-if="result.failure.hint">
                            <div class="wb__failure-label">{{ t('failureHint') }}</div>
                            <pre class="wb__failure-hint">{{ result.failure.hint }}</pre>
                        </template>
                    </div>
                    <UiAlert v-if="duplicatedColumns.length > 0" :title="t('duplicateAliasTitle')"
                        :description="t('duplicateAliasNotice')" type="warning" :closable="false" show-icon
                        class="wb__notice" />
                    <div v-for="notice in result?.notices ?? []" :key="notice" class="wb__notice-text">
                        · {{ notice }}
                    </div>
                    <div v-if="result && !result.failure" class="wb__grid">
                        <UiTable v-if="result.columns.length > 0" :data="gridRows" size="small" border
                            :max-height="360" class="wb__grid-table">
                            <UiTableColumn v-for="(name, index) in result.columns" :key="index"
                                :label="name" :prop="String(index)" min-width="120" show-overflow-tooltip>
                                <template #default="{ row }">
                                    <span v-if="row[String(index)] === null" class="wb__null">{{ t('nullValue') }}</span>
                                    <span v-else>{{ row[String(index)] }}</span>
                                </template>
                            </UiTableColumn>
                        </UiTable>
                        <UiEmpty v-else-if="!result.failure" :description="t('resultEmpty')" :image-size="60" />
                    </div>
                    <UiEmpty v-else-if="!result" :description="t('resultEmpty')" :image-size="60" />
                </div>
            </section>
        </div>
    </ContentWrap>
</template>
<script setup lang="ts">
import { UiInput, UiButton, UiEmpty, UiTooltip, UiTag, UiTable, UiTableColumn, UiAlert, UiCollapseTransition, UiPopover } from '@zjarlin/ui-overlay'
import { useNotification } from '@zjarlin/ui-ports/host/message'
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import { useCache } from '@zjarlin/ui-ports/host'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
    SqlWorkbenchService,
    type SqlColumnSummary,
    type SqlQueryResult,
    type SqlTableSummary,
    type SqlWorkbenchHealth
} from '../../../../shared/index.ts'
import { duplicateColumnsOf, limitInputOf, pruneHistory, quoteIdentifierSafely } from '../../../../shared/workbench.ts'
import { messages } from '../../../messages.ts'
import { createSqlEditor, type SqlEditor } from '../../../sql-editor.ts'
/**
 * SQL 工作台：左树（表 / 列）、右上编辑器、右下结果。
 *
 * ## 三条它必须说清楚的事
 *
 * 1. **共用连接**：看到的与改的都是应用自己那条 `GRM_DB` 连接（SQLite 部署上更是
 *    同一份内存库）。所以页头写一句「写入是真的写入」，而不是让人以为这是个沙箱。
 * 2. **重名列取不回两个值**：驱动按列名取值，`select 1 as a, 2 as a` 的两列会显示
 *    同一个数。这不是工作台的缺陷，但**不提示就会被当成数据错误**。
 * 3. **失败留在页面上**：判据拒绝的 `hint` 与库侧报错的原文都在结果区常驻，
 *    不弹完就消失 —— 那两句是用户唯一能据以修改的东西。
 */
defineOptions({ name: 'InfraSqlWorkbench' })
const { t } = useI18n({ useScope: 'local', messages })
// 页面只认契约 token，不认识 URL 也不认识传输层（HTTP 实现在 shared/api.ts）。
const workbench = useService(SqlWorkbenchService)
const { wsCache } = useCache()
/** 历史与行数上限都在页面缓存里：刷新不丢，换账号也不串（键里有 appId）。 */
const HISTORY_KEY = 'dbx:sql-history'
const LIMIT_KEY = 'dbx:sql-limit'
/** 历史只留最近的这些条：再长也只是滚动负担，而工作台的「历史」是「刚才那条」。 */
const HISTORY_CAP = 30
const health = ref<SqlWorkbenchHealth>()
/** 服务端上界与默认值；`health` 没回来之前用一对保守值，避免工具栏跳动。 */
const bounds = ref({ defaultLimit: 200, maxLimit: 5000 })
const canRead = ref(false)
const canWrite = ref(false)
const canDdl = ref(false)
const tables = ref<readonly SqlTableSummary[]>([])
const tableFilter = ref('')
const loadingTables = ref(false)
const tablesError = ref('')
const activeTable = ref('')
const columns = ref<readonly SqlColumnSummary[]>([])
const sqlText = ref('')
const limitText = ref('')
const running = ref(false)
const result = ref<SqlQueryResult>()
const executedOpen = ref(false)
// 历史记录的形状**内联**写在这里，不另立 `type`：`.vue` 里不许有模块级类型/模型
// （`frontend-architecture-check` 规则 A），而它也不是协议 —— 只有本页用。
const history = ref<readonly { readonly sql: string; readonly at: number }[]>([])
const historyOpen = ref(false)
const editorHost = ref<HTMLDivElement>()
const editorReady = ref(false)
const editorError = ref('')
let editor: SqlEditor | undefined
const visibleTables = ref<readonly SqlTableSummary[]>([])
const limitState = ref<{ valid: boolean; clamped: boolean }>({ valid: true, clamped: false })
const duplicatedColumns = ref<readonly string[]>([])
/**
 * 结果行 → `el-table` 的行。
 *
 * `el-table` 只认「对象 + 字符串路径」，而我们的行是**按列序的值数组**（见
 * `backend/rows.ts`：对象行会让重名列互相覆盖）。所以用列下标当键中转一次：
 * 值不会错位，重名列只是显示同一个值（这一点由上面的提示说明）。
 */
const gridRows = ref<readonly Record<string, unknown>[]>([])
const syncLimit = () => {
    const state = limitInputOf(limitText.value, bounds.value)
    limitState.value = { valid: state.valid, clamped: state.clamped }
    return state.limit
}
const loadTables = async () => {
    if (!canRead.value) return
    loadingTables.value = true
    tablesError.value = ''
    try {
        tables.value = await workbench.tables()
        applyFilter()
    } catch (failure) {
        tablesError.value = failure instanceof Error ? failure.message : t('loadFailed')
        tables.value = []
        applyFilter()
    } finally {
        loadingTables.value = false
    }
}
const applyFilter = () => {
    const keyword = tableFilter.value.trim().toLowerCase()
    visibleTables.value = keyword.length === 0
        ? tables.value
        : tables.value.filter((entry) => entry.table.toLowerCase().includes(keyword))
}
const openTable = async (table: string) => {
    activeTable.value = table
    try {
        columns.value = await workbench.columns(table)
    } catch {
        columns.value = []
    }
}
const insertTableName = (table: string) => {
    // 引号无条件加：表名可能带空格、中文或保留字，裸拼进 SQL 会语法错。
    const quoted = quoteIdentifierSafely(table)
    setEditorText(sqlText.value.trim().length === 0 ? `select * from ${quoted}` : `${sqlText.value.trimEnd()} ${quoted} `)
}
const setEditorText = (text: string) => {
    sqlText.value = text
    editor?.setValue(text)
}
const clearEditor = () => setEditorText('')
const loadHistory = (entry: { sql: string }) => {
    setEditorText(entry.sql)
    historyOpen.value = false
    editor?.focus()
}
const clearHistory = () => {
    history.value = []
    wsCache.set(HISTORY_KEY, [])
}
const rememberHistory = (sql: string) => {
    history.value = pruneHistory([{ sql, at: Date.now() }, ...history.value], HISTORY_CAP)
    wsCache.set(HISTORY_KEY, history.value)
}
const submit = async () => {
    const sql = editor?.value() ?? sqlText.value
    if (sql.trim().length === 0 || running.value) return
    running.value = true
    // 执行中锁住输入：「跑的是哪一版」不该成为排查时的问题。
    editor?.setReadOnly(true)
    try {
        const limit = syncLimit()
        const outcome = await workbench.query(limit === undefined ? { sql } : { sql, limit })
        result.value = outcome
        executedOpen.value = outcome.failure !== null
        duplicatedColumns.value = duplicateColumnsOf(outcome.columns)
        gridRows.value = outcome.rows.map((row, index) => {
            const record: Record<string, unknown> = { __key: index }
            row.forEach((value, column) => { record[String(column)] = value })
            return record
        })
        // 失败也进历史：用户改一版再跑，往往要对着上一版看。
        rememberHistory(sql.trim())
    } catch (failure) {
        // 走到这里说明请求本身没成（401 / 403 / 网络）。判据拒绝与库侧报错都在
        // `result.failure` 里回来，不该落到这条分支 —— 那是它们能保住原文的原因。
        result.value = {
            columns: [], rows: [], rowCount: 0, affectedRows: 0, elapsedMs: 0, truncated: false,
            notices: [], executedSql: sql.trim(),
            failure: { kind: 'database', message: failure instanceof Error ? failure.message : String(failure), hint: '' }
        }
        executedOpen.value = false
        duplicatedColumns.value = []
        gridRows.value = []
    } finally {
        running.value = false
        editor?.setReadOnly(false)
        editor?.focus()
    }
}
watch(tableFilter, applyFilter)
watch(limitText, () => {
    syncLimit()
    // 上限是「用户偏好」，跟历史一起留在缓存里；写坏了也存，下次打开时提示仍然在。
    wsCache.set(LIMIT_KEY, limitText.value)
})
onMounted(async () => {
    const storedLimit = wsCache.get<string>(LIMIT_KEY)
    if (typeof storedLimit === 'string') limitText.value = storedLimit
    const storedHistory = wsCache.get<{ sql: string; at: number }[]>(HISTORY_KEY)
    if (Array.isArray(storedHistory)) {
        history.value = storedHistory.filter((entry) => typeof entry?.sql === 'string')
    }
    syncLimit()
    try {
        const snapshot = await workbench.health()
        health.value = snapshot
        bounds.value = { defaultLimit: snapshot.defaultLimit, maxLimit: snapshot.maxLimit }
        canRead.value = snapshot.allows.includes('read')
        canWrite.value = snapshot.allows.includes('write')
        canDdl.value = snapshot.allows.includes('ddl')
        syncLimit()
    } catch (failure) {
        tablesError.value = failure instanceof Error ? failure.message : t('loadFailed')
        return
    }
    await loadTables()
    try {
        if (!editorHost.value) return
        editor = await createSqlEditor(editorHost.value, {
            value: sqlText.value,
            readOnly: false,
            onSubmit: () => {
                void submit()
                return true
            }
        })
        // 编辑器接管之后把纯文本框的内容搬过去：加载慢时用户可能已经在文本框里打了字。
        editor.setValue(sqlText.value)
        editorReady.value = true
    } catch (failure) {
        editorError.value = failure instanceof Error ? failure.message : String(failure)
    }
})
onBeforeUnmount(() => {
    editor?.dispose()
    editor = undefined
})
</script>
<style scoped>
/* 高度跟着宿主布局变量走，不写死像素（与 `DeviceWorkspace` 的 `.assets-layout` 同一条
   判据）。写 `min-height: 620px` 的后果是这一页**比视口高**：152 张表把它撑到 4400px，
   于是「左栏内部滚动」从来不会发生 —— 滚动条在最外层，选一张表之后可视区什么都没变
   （2026-12-02 实测：`.wb` 高 4259px，视口 1050px）。
   `min-height: 420px` 只兜住极矮的窗口，不让三栏被压成一条缝。 */
.wb {
    display: flex;
    gap: 12px;
    height: calc(100vh - var(--top-tool-height) - var(--tags-view-height) - var(--app-content-padding) - var(--app-content-padding));
    min-height: 420px;
}
.wb__side {
    width: 320px;
    flex: 0 0 320px;
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--el-border-color-lighter);
    padding-right: 12px;
    min-height: 0;
}
.wb__side-head {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-bottom: 8px;
}
/* 表清单与列区各自滚动，不再共用一个 `overflow: auto`。
   曾经这里是单个滚动容器：152 张表把「列」那张表顶到很远的下方，点选一张表
   之后**可视区里什么都没变**（2026-12-02 实测截图，要一路滚到底才看得到列）。
   这不是「滚动就能看见」的小事 —— 用户的判断是「点了没反应」。
   现在表清单自己滚，列区钉在下方（`max-height` 限高、自己滚），选表立刻有反馈。 */
.wb__side-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}
.wb__tables {
    list-style: none;
    margin: 0;
    padding: 0;
    /* 表清单占满剩余高度并自己滚；`min-height: 0` 是 flex 子项能滚的前提。 */
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
}
.wb__table {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 6px;
    border-radius: 4px;
    cursor: pointer;
    font-size: 13px;
}
.wb__table:hover {
    background: var(--el-fill-color-light);
}
.wb__table--active {
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
}
/* 三个子项都是 flex item，而 flex item 的自动最小尺寸是 **min-content**：
   `max-width: 80px` 会输给那条隐式的 `min-width: auto`，于是长主键名
   （`device_node_id` / `installed_rank`）把整行撑破、溢出到右侧编辑器上
   （2026-12-02 实测截图）。所以每个要让位给别人的子项都必须显式 `min-width: 0`。 */
.wb__table-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.wb__table-key {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 96px;
    overflow: hidden;
    text-overflow: ellipsis;
}
/* 夹住 `el-tag` 根元素还不够：里面那个 `__content` 是 `nowrap` 的行内块，
   宽度不受外层 `max-width` 约束，文字会继续画到边界之外。 */
.wb__table-key :deep(.el-tag__content) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.wb__table-count {
    flex: 0 0 auto;
    color: var(--el-text-color-placeholder);
    font-size: 12px;
}
.wb__columns {
    flex: 0 0 auto;
    /* 列多的时候（29 列）这一段自己滚，不去挤表清单；也没必要占满半屏。 */
    max-height: 46%;
    overflow: auto;
    margin-top: 12px;
    border-top: 1px solid var(--el-border-color-lighter);
    padding-top: 8px;
}
.wb__columns-head,
.wb__result-head,
.wb__history-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 6px;
}
.wb__section-title {
    font-weight: 600;
    font-size: 13px;
}
.wb__col-name {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
}
.wb__col-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
/* 列区标题与「把表名插进 SQL」抢同一行：标题先让位（省略号），按钮不缩。
   `el-tooltip` 会在中间插一层 wrapper，`flex` 写在 span 上不生效 —— 那一层也得是
   flex item，否则标题按 min-content 占宽，按钮被挤到下一行（实测截图）。 */
.wb__columns-head > :deep(.el-tooltip__trigger) {
    flex: 1 1 auto;
    min-width: 0;
    display: block;
    overflow: hidden;
}
.wb__columns-title {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.wb__columns-action {
    flex: 0 0 auto;
    white-space: nowrap;
}
.wb__col-key {
    color: var(--el-color-warning);
}
.wb__main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
}
.wb__toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
    flex-wrap: wrap;
}
.wb__spacer {
    flex: 1;
}
.wb__limit {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
}
.wb__limit-input {
    width: 88px;
}
.wb__limit-input.is-error :deep(.el-input__wrapper) {
    box-shadow: 0 0 0 1px var(--el-color-danger) inset;
}
.wb__gate {
    margin-bottom: 8px;
}
.wb__gate-hint {
    margin: 4px 0 0;
    font-size: 12px;
}
.wb__editor {
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    overflow: hidden;
    height: 260px;
    min-height: 160px;
}
.wb__editor--plain {
    height: auto;
}
.wb__textarea {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.wb__editor-error {
    margin: 8px;
}
.wb__result {
    margin-top: 12px;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
}
.wb__executed {
    margin: 0 0 8px;
    padding: 8px;
    background: var(--el-fill-color-light);
    border-radius: 4px;
    font-size: 12px;
    line-height: 1.5;
    white-space: pre-wrap;
    word-break: break-all;
    max-height: 120px;
    overflow: auto;
}
.wb__failure {
    border-radius: 4px;
    padding: 10px 12px;
    margin-bottom: 8px;
    border-left: 3px solid;
}
.wb__failure--rejected {
    background: var(--el-color-warning-light-9);
    border-color: var(--el-color-warning);
}
.wb__failure--database {
    background: var(--el-color-danger-light-9);
    border-color: var(--el-color-danger);
}
.wb__failure-kind {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
.wb__failure-title {
    font-weight: 600;
    margin: 2px 0 6px;
}
.wb__failure-message,
.wb__failure-hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.wb__failure-label {
    margin-top: 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
.wb__failure-hint {
    color: var(--el-text-color-regular);
}
.wb__notice {
    margin-bottom: 8px;
}
.wb__notice-text {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    margin-bottom: 4px;
}
.wb__grid {
    flex: 1;
    min-height: 0;
}
.wb__null {
    color: var(--el-text-color-placeholder);
    font-style: italic;
}
.wb__muted {
    color: var(--el-text-color-placeholder);
}
.wb__mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
}
.wb__history {
    max-height: 360px;
    overflow: auto;
}
.wb__history-list {
    list-style: none;
    margin: 0;
    padding: 0;
}
.wb__history-item {
    padding: 6px;
    border-radius: 4px;
    cursor: pointer;
}
.wb__history-item:hover {
    background: var(--el-fill-color-light);
}
.wb__history-sql {
    font-size: 12px;
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>

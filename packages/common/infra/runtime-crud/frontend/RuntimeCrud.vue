<template>
    <section v-loading="state.loading" class="runtime-crud">
        <el-alert v-if="state.error" :title="state.error" type="error" :closable="false" show-icon>
            <el-button link @click="controller.select(resource)">{{ t('retry') }}</el-button>
        </el-alert>
        <div v-if="state.metadata?.permissions.read" class="runtime-crud__toolbar">
            <el-button v-if="metadataEditable" :icon="Setting" :loading="metadataLoading" @click="openMetadataEditor">
                {{ t('metadata') }}
            </el-button>
        </div>
        <!-- 左树右表：布局本身也是元数据（`option.split`），页面不为任何一张表写死 -->
        <div v-if="state.metadata?.permissions.read && split" class="runtime-crud__split">
            <aside class="runtime-crud__aside">
                <div class="runtime-crud__aside-header">
                    <span class="runtime-crud__aside-title">{{ split.title || t('splitTitle') }}</span>
                    <el-button link :icon="Refresh" :loading="treeLoading" @click="loadTree" />
                </div>
                <el-tree ref="treeRef" :data="treeRows" :props="treeProps" node-key="value"
                    highlight-current :expand-on-click-node="false" :empty-text="t('splitEmpty')"
                    @current-change="selectTreeNode" />
            </aside>
            <div class="runtime-crud__main">
                <avue-crud v-if="state.metadata?.permissions.read" :key="resource" v-model="form"
                    v-model:page="state.page" :data="state.rows" :option="option"
                    :table-loading="state.loading" @row-save="controller.save"
                    @row-update="controller.update" @row-del="remove" @search-change="controller.search"
                    @search-reset="controller.reset" @sort-change="controller.sort"
                    @current-change="controller.current" @size-change="controller.size"
                    @refresh-change="controller.load" />
            </div>
        </div>
        <avue-crud v-else-if="state.metadata?.permissions.read" :key="resource" v-model="form"
            v-model:page="state.page" :data="state.rows" :option="option" :table-loading="state.loading"
            @row-save="controller.save" @row-update="controller.update" @row-del="remove"
            @search-change="controller.search" @search-reset="controller.reset"
            @sort-change="controller.sort" @current-change="controller.current"
            @size-change="controller.size" @refresh-change="controller.load" />
        <el-empty v-else-if="state.metadata" :description="t('denied')" />

        <el-dialog v-model="metadataDialogVisible" :title="t('metadataTitle')" width="min(1000px, 92vw)"
            destroy-on-close>
            <el-alert v-if="metadataError" :title="metadataError" type="error" :closable="false" show-icon />
            <el-form v-if="queryFields.length" label-position="top" class="runtime-crud__metadata-form">
                <el-form-item :label="t('queryFields')">
                    <el-checkbox-group v-model="selectedSearchFields">
                        <el-checkbox v-for="field in queryFields" :key="field.prop" :label="field.prop">
                            {{ field.label || field.prop }}
                        </el-checkbox>
                    </el-checkbox-group>
                </el-form-item>
            </el-form>
            <el-input v-model="metadataText" type="textarea" :rows="24" spellcheck="false"
                @input="syncMetadataDocument" />
            <template #footer>
                <el-button @click="metadataDialogVisible = false">{{ t('cancel') }}</el-button>
                <el-button type="primary" :loading="metadataSaving" @click="saveMetadata">{{ t('save') }}</el-button>
            </template>
        </el-dialog>
    </section>
</template>
<script setup lang="ts">
import { Refresh, Setting } from '@element-plus/icons-vue'
import { MENUS_CHANGED_EVENT } from '@ui-kit/features/navigation/events'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MetadataDocument, MetadataField } from '../shared/index.ts'
import { createController, initialState, type Row } from './controller.mjs'
import { messages } from './messages.ts'
import { useRuntimeCrudService } from './service.ts'

/** 左树右表的布局声明（`option.split`）解析后的形状。 */
interface SplitOption {
    resource: string
    labelProp: string
    valueProp: string
    filterProp: string
    query: Row
    title: string
}

/** 左树一行：原样保留父表字段（要拿 `filterProp` 取值），另加树自身的 `value`。 */
type TreeRow = Row & { value: string }

const props = defineProps<{ resource: string; metadataEditable?: boolean }>()
const { t } = useI18n({ useScope: 'local', messages })
const state = reactive(initialState())
const form = ref<Row>({})
// 页面只拿 token：资源端点与传输形态都由 backend 实现决定。
const service = useRuntimeCrudService()
const controller = createController(service, state, {
    failed: t('failed'), invalid: t('invalid'), denied: t('denied'), missingId: t('missingId')
})
const metadataEditable = computed(() => props.metadataEditable === true && state.metadata?.metadataEditable !== false)
const metadataDialogVisible = ref(false)
const metadataLoading = ref(false)
const metadataSaving = ref(false)
const metadataError = ref('')
const metadataText = ref('')
const metadataDocument = ref<MetadataDocument | null>(null)

/**
 * 左树右表的布局声明：`option.split`。
 *
 * 形状刻意只有六个键（都可由登记人填 JSON）：
 *
 * | 键 | 含义 |
 * | --- | --- |
 * | `resource` | 左树的资源编码（一般就是父表，例如 `dict_type`） |
 * | `labelProp` | 树节点显示哪个字段（默认 `name`） |
 * | `valueProp` | 树节点取值用哪个字段（默认 `id`） |
 * | `filterProp` | 右表按哪个字段过滤（例如 `dictType`） |
 * | `query` | 左树自己的静态过滤（例如 `{ "deleted": 0 }`） |
 * | `title` | 左树标题（缺省用组件词条「上级分类」） |
 *
 * 为什么放在元数据而不是写一个「字典页」组件：任何「父表 + 子表」形状都长得一样
 * （字典类型/字典项、产品/设备、目录/文件），写一次组件就只有一份布局知识；
 * 每加一对表只加一条 JSON。
 */
const split = computed<SplitOption | null>(() => {
    const value = state.metadata?.option?.split
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const option = value as Record<string, unknown>
    if (typeof option.resource !== 'string' || option.resource.length === 0) return null
    return {
        resource: option.resource,
        labelProp: typeof option.labelProp === 'string' ? option.labelProp : 'name',
        valueProp: typeof option.valueProp === 'string' ? option.valueProp : 'id',
        filterProp: typeof option.filterProp === 'string' ? option.filterProp : '',
        query: option.query && typeof option.query === 'object' && !Array.isArray(option.query)
            ? option.query as Row : {},
        title: typeof option.title === 'string' ? option.title : ''
    }
})
const treeRows = ref<TreeRow[]>([])
const treeLoading = ref(false)
const treeRef = ref<{ setCurrentKey?: (key: unknown) => void } | null>(null)
const treeProps = computed(() => ({ label: split.value?.labelProp ?? 'name', children: 'children' }))
const selected = ref<TreeRow | null>(null)
const queryFields = computed<MetadataField[]>(() => {
    const columns = metadataDocument.value?.option?.column
    if (!Array.isArray(columns)) return []
    return columns
})
const selectedSearchFields = computed<string[]>({
    get: () => queryFields.value.filter((field) => field.search === true).map((field) => field.prop),
    set: (selectedFields) => {
        for (const field of queryFields.value) field.search = selectedFields.includes(field.prop)
        metadataText.value = JSON.stringify(metadataDocument.value, null, 2)
    },
})
const option = computed(() => {
    const base = state.metadata?.option
    return {
        ...base,
        addBtn: state.metadata?.permissions.create === true && (!split.value || selected.value !== null),
        editBtn: state.metadata?.permissions.update === true,
        delBtn: state.metadata?.permissions.delete === true,
        viewBtn: state.metadata?.permissions.read === true
    }
})
watch(() => props.resource, (code) => {
    form.value = {}
    selected.value = null
    treeRows.value = []
    void controller.select(code)
}, { immediate: true })
// 元数据到手后才知道有没有左树：有就去取父表那一页。
watch(() => split.value?.resource, (code) => { if (code) void loadTree() })
onBeforeUnmount(controller.dispose)

/** 左树取父表的一页：分页上限 200，超出的父表不适合当树用（那是另一套「懒加载」需求）。 */
async function loadTree() {
    const current = split.value
    if (!current) return
    treeLoading.value = true
    try {
        const result = await service.page(current.resource, {
            ...current.query, pageNo: 1, pageSize: 200, orderBy: current.labelProp
        })
        treeRows.value = (result.list ?? []).map((row) => ({
            ...row,
            value: String(row[current.valueProp] ?? '')
        })).filter((row) => row.value !== '')
        // 默认选中第一项：右表要是「整表混着所有类型」，用户第一眼看到的是无序数据。
        if (selected.value === null && treeRows.value.length > 0) {
            const first = treeRows.value[0] as TreeRow
            treeRef.value?.setCurrentKey?.(first.value)
            selectTreeNode(first)
        }
    } catch (error) {
        // 左树取不到不该把右表一起打成错误态：右表是整表视图，仍然可用。
        ElMessage.error(error instanceof Error ? error.message : t('failed'))
    } finally {
        treeLoading.value = false
    }
}

function selectTreeNode(row: TreeRow | null) {
    selected.value = row
    const current = split.value
    if (!current || current.filterProp === '') return
    void controller.setBase(row === null ? {} : { [current.filterProp]: row[current.valueProp] })
}

async function openMetadataEditor() {
    metadataLoading.value = true
    metadataError.value = ''
    try {
        const row = await service.definition(props.resource)
        if (row?.code !== props.resource || typeof row.definition !== 'string') {
            throw new Error(t('metadataMissing'))
        }
        const document: unknown = JSON.parse(row.definition)
        if (!isMetadataDocument(document)) {
            throw new Error(t('metadataInvalid'))
        }
        metadataDocument.value = document
        metadataText.value = JSON.stringify(metadataDocument.value, null, 2)
        metadataDialogVisible.value = true
    } catch (error) {
        ElMessage.error(error instanceof Error ? error.message : t('failed'))
    } finally {
        metadataLoading.value = false
    }
}

function syncMetadataDocument() {
    try {
        const next: unknown = JSON.parse(metadataText.value)
        if (isMetadataDocument(next)) {
            metadataDocument.value = next
        }
    } catch {
        // 保存时统一校验并展示语法错误；编辑过程中保留用户原文。
    }
}

async function saveMetadata() {
    metadataSaving.value = true
    metadataError.value = ''
    try {
        const parsed: unknown = JSON.parse(metadataText.value)
        if (!isMetadataDocument(parsed)) {
            throw new Error(t('metadataInvalid'))
        }
        const definition = parsed
        if (definition.code !== props.resource) {
            throw new Error(t('metadataCodeMismatch'))
        }
        await service.saveDefinition(props.resource, definition)
        metadataDialogVisible.value = false
        ElMessage.success(t('saved'))
        await controller.select(props.resource)
        window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))
    } catch (error) {
        metadataError.value = error instanceof Error ? error.message : t('failed')
    } finally {
        metadataSaving.value = false
    }
}

function isMetadataDocument(value: unknown): value is MetadataDocument {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function remove(row: Row, index: number, done: () => void) {
    try {
        await ElMessageBox.confirm(t('remove'), t('confirm'), {
            confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
        })
    } catch { return }
    await controller.remove(row, index, done)
}
</script>

<style scoped>
.runtime-crud__toolbar {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 8px;
}

.runtime-crud__metadata-form {
    margin-bottom: 12px;
}

/* 左树右表：树宽固定、表格自适应；窄屏下退化成上下两块，不做第二套布局组件。 */
.runtime-crud__split {
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr);
    gap: 12px;
    align-items: start;
}

@media (max-width: 900px) {
    .runtime-crud__split {
        grid-template-columns: minmax(0, 1fr);
    }
}

.runtime-crud__aside {
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 4px;
    padding: 8px;
    max-height: 70vh;
    overflow: auto;
}

.runtime-crud__aside-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
}

.runtime-crud__aside-title {
    font-weight: 600;
}

.runtime-crud__main {
    min-width: 0;
}
</style>

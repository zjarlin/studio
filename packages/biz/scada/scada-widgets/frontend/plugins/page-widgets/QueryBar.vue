<script setup lang="ts">
import type { NodeDataRequest, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import { ElButton, ElForm, ElFormItem, ElInput, ElOption, ElSelect } from 'element-plus'
import { computed, reactive, watch } from 'vue'
import { effectiveQueryFields, withMetaConfig } from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'
import type { QueryFieldMeta } from './types.ts'

// 查询栏控件：查询区域是按配置循环渲染出来的，字段顺序、标签、占位与控件类型都来自节点配置；
// 未配置时回落到数据来源的默认字段。查询/重置只上抛给宿主，不自行取数。
// 控件用 Element Plus 的表单/输入组件，和生成页同一套外观；弹层不 teleport 到 body，
// 因为整个控件层被画布 `scale()` 过，弹到外面的下拉会错位。
const props = defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    data?: Record<string, unknown>
    editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()


const source = computed(() => String(props.config.source ?? 'product'))
// 节点配置 + 来源登记声明：合并顺序只在共享纯函数里定义一次，控件不自己判断谁覆盖谁。
const effectiveConfig = computed(() =>
    withMetaConfig(props.config, { sourceDescriptor: props.data?.sourceDescriptor })
)
// 查询字段同样接受运行期元数据：绑定把值传进来后，筛选条件可以整组替换。
const items = computed(() =>
    (effectiveQueryFields(source.value, effectiveConfig.value, props.data?.meta) as QueryFieldMeta[]).map((field) => ({
        prop: field.key,
        label: field.label,
        placeholder: field.placeholder || '请输入' + field.label,
        type: field.type,
        options: field.options ?? []
    }))
)

const values = reactive<Record<string, string>>({})
watch(items, (list) => {
    for (const field of list) {
        if (values[field.prop] === undefined) values[field.prop] = ''
    }
}, { immediate: true })
watch(() => (props.data?.query as Record<string, unknown>) ?? {}, (injected) => {
    for (const field of items.value) {
        const value = injected?.[field.prop]
        values[field.prop] = value === undefined || value === null ? '' : String(value)
    }
}, { deep: true, immediate: true })

function search() {
    emit('request', {
        kind: 'query',
        params: { source: String(props.config.source ?? ''), query: { ...values } }
    })
}
function reset() {
    for (const field of items.value) values[field.prop] = ''
    emit('request', { kind: 'reset', params: { source: String(props.config.source ?? '') } })
}
</script>

<template>
    <PagePanel v-if="items.length || editing" kind="query-bar" :background="String(config.panelBackground ?? '')"
        :border="String(config.panelBorder ?? '')" :title="String(config.title ?? '查询')" :status="String(data?.status ?? 'idle')"
        :error="data?.error ? String(data.error) : ''">
        <!-- form 只是布局壳：绝不能让回车/点击触发浏览器原生提交。 -->
        <ElForm class="query-grid" label-width="auto" @submit.prevent>
            <ElFormItem v-for="item in items" :key="item.prop" :label="item.label">
                <ElSelect v-if="item.type === 'select'" :model-value="values[item.prop]" class="query-field" clearable
                    placeholder="全部" :teleported="false" :disabled="editing === true" :aria-label="item.label"
                    @update:model-value="(value: string) => (values[item.prop] = value ?? '')">
                    <ElOption v-for="option in item.options" :key="option.value" :label="option.label"
                        :value="option.value" />
                </ElSelect>
                <ElInput v-else :model-value="values[item.prop]" class="query-field" clearable
                    :placeholder="item.placeholder" :disabled="editing === true" :aria-label="item.label"
                    @update:model-value="(value: string) => (values[item.prop] = value ?? '')" @keyup.enter="search" />
            </ElFormItem>
            <ElFormItem class="query-actions">
                <ElButton type="primary" :disabled="editing === true" @click="search">查询</ElButton>
                <ElButton :disabled="editing === true" @click="reset">重置</ElButton>
            </ElFormItem>
        </ElForm>
    </PagePanel>
</template>

<style scoped>
.query-grid {
    align-items: flex-end;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 8px;
}

.query-grid :deep(.el-form-item) {
    margin-bottom: 4px;
    margin-right: 0;
}

.query-field {
    width: 160px;
}

/* 按钮组永远落在**最后一行的右端**。
 *
 * 三字段页（post-page / role-page / tenant-page）在 1040 宽的画面上，760 宽的查询栏
 * 装不下「三字段 + 查询 + 重置」，必然换行。默认它跟在第三个字段右边、落在下一行的
 * 左端 —— 看起来像「按钮被挤掉了」。`margin-left: auto` 把它推到右端，与生成页的
 * 表单按钮位置一致；单行时同样靠右，不会顶着最后一个输入框。 */
.query-actions {
    margin-left: auto;
}

.query-actions :deep(.el-form-item__content) {
    gap: 8px;
}
</style>

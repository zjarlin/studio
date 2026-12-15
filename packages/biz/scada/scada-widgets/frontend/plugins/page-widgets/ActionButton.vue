<script setup lang="ts">
import { checkPermi } from '@zjarlin/ui-ports/host'
import { ElButton } from 'element-plus'
import type { NodeDataRequest, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types';
import { computed } from 'vue'
import { allowsPermission, resolveActionButtonType } from './page-widgets.mjs'

// 按钮控件：把配置化的动作/链接上抛，宿主决定执行什么，控件不自行访问网络。
const props = defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    data?: Record<string, unknown>
    editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

/** 视觉类型来自配置（面板可选）；已存画面没有这一项时回落 `primary`，见契约层白名单。 */
const buttonType = computed(() => resolveActionButtonType(props.config))

/**
 * 权限门控：配了 `permission` 就按宿主的 `checkPermi` 判，没配就一律显示。
 *
 * `checkPermi` 是同步函数但读的是宿主的响应式会话，所以放进 `computed` 后
 * 权限刷新（换角色、登出）会让按钮自动显隐，控件不需要额外订阅。
 * 设计态（`editing`）不门控：编排页面时要能看见全部按钮，否则「配了什么」看不出来。
 */
const permitted = computed(() => {
    if (props.editing === true) return true
    return allowsPermission(props.config.permission, checkPermi)
})

/** 参数既可以是图纸里的对象，也可以是属性面板里手写的 JSON 文本；非法 JSON 按空参数处理。 */
function parsePayload(value: unknown): unknown {
    if (typeof value !== 'string') return value ?? {}
    const text = value.trim()
    if (!text) return {}
    try {
        return JSON.parse(text)
    } catch {
        return {}
    }
}

function fire() {
    const action = String(props.config.action ?? '')
    if (!action || props.editing === true || permitted.value === false) return
    // source 让工具按钮能作用于对应数据来源（例如“新增产品”）；留空则交给宿主判断。
    emit('request', {
        kind: 'action',
        params: {
            source: String(props.config.source ?? ''),
            action,
            payload: parsePayload(props.config.payload)
        }
    })
}
</script>

<template>
    <!-- 无权限时整块不渲染：留一个灰按钮在画布上会让人以为「点了会有反应」。 -->
    <!-- 必须是真 `el-button`：手写 <button> 没有 Element Plus 的主题/焦点/禁用样式，
         在画布上看起来就像一个没套任何组件库的原生按钮。`type` 是视觉类型，
         原生元素的 type="button" 语义走 `native-type`，不能混在一起。 -->
    <ElButton v-if="permitted" :type="buttonType" native-type="button" :disabled="editing === true"
        :style="{ width: String(config.width ?? ''), height: String(config.height ?? '') }" @click="fire">
        {{ String(config.text ?? '按钮') }}
    </ElButton>
</template>

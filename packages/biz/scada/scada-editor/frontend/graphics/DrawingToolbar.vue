<script setup lang="ts">
import { SHAPE_KINDS, type DrawingScene, type ShapeKind } from '@scada-kernel/graphics/scene.mjs'
import { ElButton, ElColorPicker, ElOption, ElSelect } from 'element-plus'
import type { Component } from 'vue'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'

// 取回 props：`backgroundDraft` 要读当前底色做取色器的初值（`props.scene.background`）。
const props = defineProps<{
    managed: boolean
    editing: boolean
    canUndo: boolean
    canRedo: boolean
    connecting: boolean
    canCopy: boolean
    canRemove: boolean
    scene: DrawingScene
    /** 当前选中的对象 id（图元或形状）；只用于判断画面背景是否被面板盖住。 */
    selectedId?: string
    contributions: Component[]
    /** 嵌入式宿主（IDE/CAD 布局）：全部工具压成一行，窄屏横向滚动而不是换行吃画布高度。 */
    compact?: boolean
    propertyTab?: string
    propertiesOpen?: boolean
}>()

const emit = defineEmits<{
    openProperties: [tab: string]
    edit: []
    preview: []
    undo: []
    redo: []
    connect: []
    batchConnect: []
    batchDisconnect: []
    dataConnections: []
    duplicate: []
    remove: []
    fit: []
    zoomIn: []
    zoomOut: []
    commands: []
    addShape: [kind: ShapeKind]
    /** 画面底色：`undefined` 表示回到「跟随主题」。 */
    background: [color: string | undefined]
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

// 紧凑布局里形状工具收进一个下拉：8 个独立按钮在嵌入式后台里会占掉半行宽度，
// 而插入形状本质是一次性动作，不需要常驻按钮。非紧凑布局保持原有按钮组。
//
// 下拉是不保留选中值的「命令式」用法：`el-select` 里空串等同「没选」，所以用哨兵值
// `''` 之外的空值无法表达「请选择」占位；这里保留空串作为模型值，选中后立刻清空。
const shape = ref<ShapeKind | ''>('')

/**
 * 「画面背景」浮层的开关与草稿色。
 *
 * 图元自己的 `decoration.background` 只能涂选中对象的外框 —— 整张画面之前
 * **没有任何地方**能改底色：`DrawingCanvas` 画的是主题里的 `chrome.canvasBg`，
 * `exportSceneSvg` 写死 `#0f1b28`。于是浅色业务页放进画布只有「白底深色底」二选一，
 * 而这件事在界面上无处可改。
 *
 * `props.scene.background` 是唯一事实源：没设时取色器显示当前主题画布色，但**不会**
 * 把它写回文档 —— 点一下取色器就存一份「看起来一样」的底色，之后切主题不再跟随，
 * 这种「没改却存了」最难排查。
 */
const backgroundOpen = ref(false)
const backgroundDraft = computed<string>({
    get: () => props.scene.background ?? '#0f1b28',
    set: (value) => emit('background', value)
})
/**
 * 当前选中的图元是否自带不透明面板底色。
 *
 * 判据只看「有没有」而不估算遮挡面积：`decoration.background` 是整块面板的填充，
 * 只要它不是 `transparent`，选中的那颗图元就在画面背景之上。要精确判断「背景还露不露」
 * 得做几何求交，而这里的用途只是给作者一句解释，不值那份复杂度。
 */
const panelCoversBackground = computed(() => {
    const decoration = (props.scene.nodes.find((node) => node.id === props.selectedId)?.decoration
        ?? props.scene.shapes?.find((shape) => shape.id === props.selectedId)?.decoration) as
        { background?: string } | undefined
    const fill = decoration?.background
    return typeof fill === 'string' && fill.length > 0 && fill !== 'transparent' && fill !== 'none'
})

function resetBackground() {
    emit('background', undefined)
    backgroundOpen.value = false
}

function insertShape(value: ShapeKind | '') {
    shape.value = ''
    if (!value) return
    emit('addShape', value)
}
</script>

<template>
    <div class="drawing-toolbar" :class="{ compact }">
        <component v-for="(component, index) in contributions" :key="index" :is="component" :scene="scene"
            :editing="editing" />
        <div v-if="editing" class="tool-group property-tools" :aria-label="t('properties')">
            <ElButton v-for="tab in ['capabilities', 'color', 'motion', 'basic', 'geometry']" :key="tab" text
                size="small" :class="{ 'is-active': propertiesOpen && propertyTab === tab }" :disabled="!canCopy"
                :aria-pressed="propertiesOpen && propertyTab === tab" @click="emit('openProperties', tab)">
                {{ t('tabs.' + tab) }}
            </ElButton>
        </div>
        <div v-if="!managed" class="tool-group">
            <ElButton text size="small" :type="editing ? 'primary' : ''" :aria-pressed="editing"
                @click="emit('edit')">
                {{ t('edit') }}
            </ElButton>
            <ElButton text size="small" :type="!editing ? 'primary' : ''" :aria-pressed="!editing"
                @click="emit('preview')">
                {{ t('preview') }}
            </ElButton>
        </div>
        <div class="tool-group">
            <ElButton text size="small" :type="connecting ? 'primary' : ''" :aria-pressed="connecting"
                :disabled="!editing" :title="t('connectHint')" @click="emit('connect')">
                {{ t(connecting ? 'connecting' : 'connect') }}
            </ElButton>
            <ElButton v-if="editing" text size="small" :disabled="scene.nodes.length < 2"
                @click="emit('batchConnect')">
                {{ t('batchConnections.add') }}
            </ElButton>
            <ElButton v-if="editing" text size="small" type="danger" :disabled="!scene.connections.length"
                @click="emit('batchDisconnect')">
                {{ t('batchConnections.remove') }}
            </ElButton>
            <ElButton v-if="editing" text size="small" data-testid="fbd-connections"
                @click="emit('dataConnections')">
                {{ t('dataConnections') }}
            </ElButton>
            <ElButton text size="small" :disabled="!canCopy || !editing" @click="emit('duplicate')">
                {{ t('copy') }}
            </ElButton>
            <ElButton text size="small" type="danger" :disabled="!canRemove || !editing" @click="emit('remove')">
                {{ t('remove') }}
            </ElButton>
        </div>
        <div class="tool-group">
            <ElButton text size="small" :disabled="!canUndo || !editing" :title="t('undo')" :aria-label="t('undo')"
                @click="emit('undo')">
                {{ t('undo') }}
            </ElButton>
            <ElButton text size="small" :disabled="!canRedo || !editing" :title="t('redo')" :aria-label="t('redo')"
                @click="emit('redo')">
                {{ t('redo') }}
            </ElButton>
        </div>
        <div class="tool-group">
            <ElButton text size="small" @click="emit('fit')">{{ t('fit') }}</ElButton>
            <ElButton text size="small" @click="emit('zoomOut')">{{ t('zoomOut') }}</ElButton>
            <ElButton text size="small" @click="emit('zoomIn')">{{ t('zoomIn') }}</ElButton>
            <ElButton text size="small" :disabled="!editing" @click="emit('commands')">
                {{ t('commands') }}
            </ElButton>
            <ElButton text size="small" :disabled="!editing" data-testid="screen-background"
                :class="{ 'is-active': Boolean(scene.background) }" :title="t('screenBackgroundHint')"
                @click="backgroundOpen = !backgroundOpen">
                {{ t('screenBackground') }}
            </ElButton>
        </div>
        <div v-if="backgroundOpen && editing" class="tool-group background-tools"
            :aria-label="t('screenBackgroundTitle')">
            <span class="background-label">{{ t('screenBackgroundTitle') }}</span>
            <ElColorPicker v-model="backgroundDraft" size="small"
                :predefine="['#ffffff', '#f5f7fa', '#0f1b28', '#0b1a2b', '#1e3a5f', '#0d1a29', '#101828', '#111827']" />
            <ElButton text size="small" :disabled="!scene.background" @click="resetBackground">
                {{ t('screenBackgroundReset') }}
            </ElButton>
            <!-- 选中一颗自带面板底色的图元时，画面背景被它整块盖住：颜色改了但画布上看不出，
                 作者会以为取色器没接线。这里就地解释，并把「往哪改」直接说出来。 -->
            <span v-if="panelCoversBackground" class="background-covered">{{ t('screenBackgroundCovered') }}</span>
        </div>
        <div v-if="!compact" class="tool-group" :aria-label="t('shapes.title')">
            <ElButton v-for="kind in SHAPE_KINDS" :key="kind" size="small" :disabled="!editing" :draggable="editing"
                @dragstart="$event.dataTransfer?.setData('application/x-scada-shape', kind)"
                @click="emit('addShape', kind)">
                {{ t('shapes.' + kind) }}
            </ElButton>
        </div>
        <div v-else class="tool-group" :aria-label="t('shapes.title')">
            <ElSelect v-model="shape" class="shape-select" size="small" :placeholder="t('shapes.title')"
                :aria-label="t('shapes.title')" :title="t('shapes.title')" :disabled="!editing"
                popper-class="scada-select-popper" @change="insertShape">
                <ElOption value="" :label="t('shapes.title')" />
                <ElOption v-for="kind in SHAPE_KINDS" :key="kind" :value="kind" :label="t('shapes.' + kind)" />
            </ElSelect>
        </div>
    </div>
</template>

<style scoped>
.drawing-toolbar,
.drawing-toolbar * {
    box-sizing: border-box;
}

/* 工具条只负责排布：控件本身是 el-button / el-select，外观走组件库（含深色令牌）。
 * 这里不写 `button {}` 这类「类 + 类型」选择器 —— 它的优先级高于 `.el-button`，
 * 会把组件库的边框、内边距、背景整片盖回去，看上去又变成原生按钮。 */
.drawing-toolbar {
    min-height: 36px;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 6px;
    border-bottom: 1px solid var(--edge);
    background: var(--scada-bg-toolbar);
    flex-wrap: wrap;
}

/* el-button 默认带 `margin-left: 12px`（相邻按钮间距），这里已经有 gap，叠出来会顶散网格。 */
.drawing-toolbar .tool-group > .el-button + .el-button {
    margin-left: 0;
}

.tool-group {
    display: flex;
    flex-wrap: wrap;
    min-width: 0;
    gap: 4px;
    padding-right: 8px;
    border-right: 1px solid var(--scada-edge);
}

.tool-group:last-child {
    border: 0;
    padding: 0;
}

/* 文字按钮的高度跟工具条的行高对齐（el-button 默认 24px 小尺寸 + 5px 内边距会顶高一行）。 */
.tool-group > .el-button {
    height: 26px;
    padding: 0 7px;
}

/* 属性页签的选中态：text 按钮本身没有底色，浅色描边又会被误读成「禁用」，
 * 这里只补一层与画布一致的选中底色（与组件库的 hover 底同一套令牌）。 */
.property-tools > .el-button.is-active {
    background: var(--scada-bg-active);
    color: var(--scada-text-accent);
}

/* 紧凑（嵌入式 CAD）布局：一行工具 + 横向滚动，把高度还给画布。 */
.drawing-toolbar.compact {
    min-height: 36px;
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: thin;
    gap: 4px;
    padding: 3px 8px;
}

.drawing-toolbar.compact .tool-group {
    flex: 0 0 auto;
    flex-wrap: nowrap;
}

.drawing-toolbar.compact .tool-group:last-child {
    padding-right: 2px;
}

/* 窄屏横向滚动条默认是 15px 高的系统滚动条，会白吃掉一行按钮的视觉高度；
   这里压成 4px 半透明细条，滚动能力保留但不抢注意力。 */
.drawing-toolbar.compact::-webkit-scrollbar {
    height: 4px;
}

.drawing-toolbar.compact::-webkit-scrollbar-thumb {
    border-radius: 2px;
    background: var(--scada-edge, #ffffff18);
}

.drawing-toolbar.compact::-webkit-scrollbar-track {
    background: transparent;
}

/* 形状下拉：只限定宽度，皮肤交给组件库。 */
.shape-select {
    width: 110px;
}
/* 「面板底色盖住了画面背景」这句解释：与取色器同一行，颜色比正文弱一档，
   它在说的是「你看到的没变是正常的」，不该抢工具栏的注意力。 */
.background-covered {
    max-width: 460px;
    color: var(--scada-text-faint);
    font-size: 10px;
    line-height: 1.3;
}
</style>

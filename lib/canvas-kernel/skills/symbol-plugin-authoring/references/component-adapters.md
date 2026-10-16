# 已有组件适配

权威类型：`ui/src/plugin/types.d.mts`。消费示例：`full-stack-scada/ui/src/graphics/IndustrialLibrary.vue`。

选择 `component` 时，用一个薄 Vue 适配组件将第三方 props/emits 收口：

```vue
<script setup lang="ts">
import ExistingControl from './ExistingControl.vue'
import type { EventPayload, SymbolNodeView } from '../../../../ui/src/plugin/types.d.mts'
defineProps<{ node: SymbolNodeView; config: Record<string, unknown>; editing: boolean }>()
const emit = defineEmits<{ event: [payload: EventPayload] }>()
</script>
<template>
  <ExistingControl :label="config.label" :value="node.value"
    @change="emit('event', { type: 'CHANGE', value: $event })" />
</template>
```

示例中的相对导入须按适配组件位置调整。第三方组件依赖沿用宿主锁文件，禁止引入另一份 Vue。非 Vue 的 DOM/chart 组件在适配组件的 mount/unmount 中创建与销毁实例；不通过动态字符串代码加载。

插件符号声明 `component: Adapter`。适配组件只在运行态挂载，退出运行即卸载；设计态只显示 Leafer `parts` 静态代理。仍提供 `parts`，作为图库缩略图和 SVG 导出降级表示。节点的身份、几何、配置写入图纸；组件类型、回调函数只存于已注册代码。交互组件的 DOM 层会随画布视口和节点几何同步；设计态指针交给 Leafer 编辑器，运行态允许组件输入。

`CLICK`、`DOUBLE_CLICK`、六种原生指针事件由组件层自动派发；适配组件用 `event` 输出 `CHANGE` 等额外语义事件，避免重复输出同一原生点击。宿主 `dispatch({ type, nodeId, value })` 可驱动 `TIMER` 与外部数据 `CHANGE`，进入运行态会派发 `LOAD`。编辑态不派发动作。

需要展示业务数据（列表、分类树、统计）的组件走数据注入通道：宿主按节点 ID 传 `pageData`，组件只渲染；组件需要新数据时抛 `request`（`{ kind, params }`），由宿主取数后重新注入。组件不得自行调用接口，也不得把取数结果写回 `node.config`。组件需要设计态可见时声明 `previewComponent: true`，此时设计态只渲染只读预览。

选择 `render` 时，用 `render({ group, node, palette, editing, dispatch })` 向 Leafer group 加入自定义对象。返回资源清理函数；重画和卸载都会调用它。清理按创建顺序的逆序执行，单个清理失败仍继续释放其他实例，最后汇总抛出错误。重画、退出运行态、切换图纸、注销插件和卸载后，旧实例持有的 `dispatch` 失效；适配器仍须主动取消定时器和网络订阅。不得把运行实例写入 `node.config`。图库卸载时先释放子画布实例，再释放插件租约与共享资源。组件层由 Vue 负责卸载；资源生命周期仍应在适配组件中处理。

slots 的真实宿主协议：`leftPanel`/`toolbar` 接收 `scene`、`editing`；`rightPanel` 再接收 `node`；`inspector` 接收 `node`、`editing`、`update`。调用 `update({ config })` 走原有图纸命令、撤销与校验链。动态注销插件时订阅更新会卸载其贡献组件。

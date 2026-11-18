# 插件贡献契约

权威类型位于 `frontend/plugin/types.d.mts`，对外导出为 `@zjarlin/canvas-kernel/plugin`。

## CanvasPlugin

- `id`：插件包全局唯一标识。
- `symbols`：一个或多个 `SymbolPlugin`。
- `slots`：可选的 `leftPanel`、`rightPanel`、`inspector`、`toolbar` Vue 组件数组。
- `setup` / `dispose`：可选同步生命周期。抛错会终止注册或注销。

## SymbolPlugin

- `id`、`name`、`category`：身份与展示元数据。
- `width`、`height`：正数本地坐标尺寸。
- `parts`：路径或文本零件；`id` 在图元内唯一。
- `ports`：具名端口；坐标必须位于图元尺寸内。
- `properties`、`events`：可选贡献数组。
- `component`：可选 Vue 组件类型，接收 `node/config/data/editing`，通过 `event` 输出语义事件，通过 `request` 上抛取数/动作请求。
- `previewComponent`：可选布尔值；为 true 时该图元组件在设计态也挂载（只读预览），默认仅运行态挂载。
- `render(context)`：可选 Leafer 扩展渲染函数，返回资源清理函数。
- `parts` 始终用于缩略图与 SVG 降级导出，不含组件运行实例。

## PropertyContribution

- `key`、`label`、`kind` 必填；kind 为 `text`、`number`、`select`、`color`、`boolean`、`binding`、`list`、`id`、`json`。
`json` 表示整段结构（如表单规则数组）：保存期只校验纯 JSON 与大小上限，不按标量裁剪。
- `default`、`options`、`group` 用于 schema 化属性面板。
- `apply(value, node)` 是可选纯函数，只返回节点补丁，不直接修改传入节点。

## EventContribution

- `id` 在图元内唯一，`kind` 必须来自事件目录，`label` 用于配置界面。
- `payloadSchema` 描述事件参数。
- `onEvent(payload, node)` 只返回动作数组或 `void`，禁止直接执行网络、设备写入、导航和脚本。

## NodeDataRequest

- `{ nodeId, kind, params }`；`kind` 取 `query`、`refresh`、`select`、`reset`、`action`、`category`、`submit`。
`submit` 表示控件已自行完成校验并请求宿主落库（例如表单图元提交），值在 `params` 里，内核不解释其结构。
- 内核只把请求带上节点标识逐层转发给宿主；宿主负责鉴权、接口调用、错误提示与变更动作执行，控件不得直接访问网络。
- 宿主通过 `pageData` 按节点 ID 注入渲染数据；失败必须在数据里显式暴露（例如 `status: 'error'` 与 `error` 文本），不得静默成空数据。

## SlotContribution

slots 只贡献 Vue 组件类型，不传组件实例。宿主决定渲染顺序、权限、状态与依赖注入；插件不得创建应用壳或全局挂载点。

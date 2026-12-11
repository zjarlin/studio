# FormCreate

form-create 的**接口字段**工厂：`useApiSelect` —— 表单规则里写一行 `type`，页面拿到一个
「挂载时请求 `url`、按字段取出选项」的控件。

```vue
<script setup lang="ts">
// 安装一次；之后规则里就能写 type: 'api-select'
import { useApiSelect } from '@ui-kit/components/form-create'
</script>
```

`useApiSelect({ name, url, labelField, valueField })` 返回一个组件：挂载时请求 `url`，
按 `labelField` / `valueField` 取标签与值，支持 `method`、`remote`（远程搜索）、
`multiple`、`parseFunc`（自定义解析）与 `selectType`。返回体可以是数组，也可以是带 `list`
的分页结构；两者都不是时只告警、不猜结构 —— 猜错的选项比没有选项更难查。

| 字段          | 说明                                                   |
| ------------- | ------------------------------------------------------ |
| `name`        | 注册到 form-create 的字段名                            |
| `url`         | 选项来源接口；为空时不发请求（空选项）                 |
| `labelField`  | 选项标签字段，默认 `label`                             |
| `valueField`  | 选项值字段，默认 `value`                               |
| `method`      | `GET`（拼 query）/ `POST`（发 data）                   |
| `remote`      | 远程搜索：把输入值按 `remoteField` 带上                |
| `parseFunc`   | 自定义解析（字符串，运行时求值）                       |
| `selectType`  | `select` / `radio` / `checkbox`                        |

请求走 `@zjarlin/http/client`（容器里的 `HOST_REQUEST_CLIENT`）：字段不自己建 axios 实例，
否则「页面发出去的请求」会有第二个真相源。

> **`DictSelect` 不在这里**：它只认 `dictType`，选项来自字典 store，属字典领域。
> 入口是 `@zjarlin/system-dict-ui/DictSelect.vue`，文档同住字典域。
> 判据是「一个字段的知识属于谁」，不是「两个字段都长得像 form-create 适配器」。

## 形态

**没有截图**，也不打算补：`useApiSelect` 是一个工厂，形态由传入的 `url` 与 `selectType` 决定，
截图壳只能编一个假接口，截出来的不是它真实使用时的样子。字段装配由页面负责，
验收看的是页面本身。`DictSelect` 的三种形态截图在字典包里。

> 没有截图：`useApiSelect` 是返回字段渲染器的纯适配器，没有独立可截图的组件根节点。

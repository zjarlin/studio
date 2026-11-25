# FormCreate

form-create 的自定义字段实现：`DictSelect` 与 `useApiSelect`。两者都是「表单规则里写一行
`type`，页面拿到一个能用的控件」，所以实现留在这里，任何应用的规则都能复用同一份。

```vue
<script setup lang="ts">
// 安装一次；之后规则里就能写 type: 'dict-select' / 'api-select'
import { DictSelect } from '@ui-kit/components/form-create'
</script>
```

字典字段 `dict-select` 只认 `dictType`，选项从宿主字典端口取（`getStrDictOptions` /
`getIntDictOptions` / `getBoolDictOptions`），不读壳的 store、不写死枚举。

| prop        | 类型                          | 默认     | 说明                       |
| ----------- | ----------------------------- | -------- | -------------------------- |
| `dictType`  | `string`                      | —        | 字典类型（必填）           |
| `valueType` | `'str' \| 'int' \| 'bool'`    | `str`    | 字典值类型，决定取哪档选项 |
| `selectType`| `'select' \| 'radio' \| 'checkbox'` | `select` | 同一份字典的三种形态 |

三种形态共用同一份字典，是为了让「一个枚举在筛选条里是下拉、在详情里是单选」不必复制数据。

接口字段 `useApiSelect({ name, url, labelField, valueField })` 返回一个组件：挂载时请求
`url`，按 `labelField` / `valueField` 取标签与值，支持 `method`、`remote`（远程搜索）、
`multiple`、`parseFunc`（自定义解析）与 `selectType`。返回体可以是数组，也可以是带 `list`
的分页结构；两者都不是时只告警、不猜结构 —— 猜错的选项比没有选项更难查。

> 这两个字段**没有截图**：需要 form-create 运行时把规则渲染成表单，还要有一个真实接口返回
> 选项。截图壳只挂单个组件，伪造成一道「表单」会截出并不存在的形态，不如不截。
> `DictSelect` 单体的三种形态见本目录 `docs/dict-select.png`。

## 形态

![DictSelect](./docs/dict-select.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-dict-select` 生成（同一个字典派生出下拉 / 单选 / 多选三形态）。

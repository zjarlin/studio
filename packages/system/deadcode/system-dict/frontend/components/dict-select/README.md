# DictSelect

按字典类型渲染下拉 / 单选 / 多选，供 form-create 规则里的 `dict-select` 字段使用。

```vue
<script setup lang="ts">
import { DictSelect } from '@zjarlin/system-dict-ui/DictSelect.vue'
// 安装一次；之后规则里就能写 type: 'dict-select'
</script>
```

选项直接来自本包 store（`getStrDictOptions` / `getIntDictOptions` / `getBoolDictOptions`），
`dictType` 是唯一必填项：同一个字典既能当下拉，也能当单选组与多选组，不必复制数据。

| prop        | 类型                          | 默认     | 说明                       |
| ----------- | ----------------------------- | -------- | -------------------------- |
| `dictType`  | `string`                      | —        | 字典类型编码（必填）       |
| `valueType` | `'str' \| 'int' \| 'bool'`    | `str`    | 字典值类型，决定取哪档选项 |
| `selectType`| `'select' \| 'radio' \| 'checkbox'` | `select` | 同一份字典的三种形态 |

> 它以前在 `@zjarlin/ui-kit/components/form-create`，与通用的 `useApiSelect` 同名同住。
> 但那两个字段的判据不一样：`useApiSelect` 只认「一个返回列表的 URL」，与业务无关；
> 本组件只认 `dictType`，是字典领域的实例化。放在 ui-kit 会让通用层去依赖字典 store，
> 而 ui-kit 的字典依赖已经整块搬到本包 —— 现在它与 `DictTag`、store 同住字典域。

## 形态

![DictSelect](./docs/dict-select.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-dict-select` 生成（同一个字典派生出下拉 / 单选 / 多选三形态）。

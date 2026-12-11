# Form

schema 驱动的表单容器：把 `FormSchema[]` 摊成 `ElFormItem` + 实际控件，支持栅格、自动
占位符、label 说明气泡与插槽覆盖。

```vue
<Form :schema="schema" :model="form" :is-col="true" @register="register" />
```

| prop                 | 类型             | 默认  | 说明                                     |
| -------------------- | ---------------- | ----- | ---------------------------------------- |
| `schema`             | `FormSchema[]`   | `[]`  | 字段定义                                 |
| `model`              | `object`         | `{}`  | 表单数据                                 |
| `isCol`              | `boolean`        | false | 是否套 `ElRow/ElCol` 栅格                |
| `labelWidth`         | `string \| number` | `auto` | label 宽度                            |
| `autoSetPlaceholder` | `boolean`        | true  | 自动按控件类型补「请输入 / 请选择」      |
| `isCustom`           | `boolean`        | false | 只渲染默认插槽，由调用方自己排版         |
| `vLoading`           | `boolean`        | false | 加载遮罩                                 |

`schema` 项常用字段：`field`、`label`、`component`（`componentMap` 的键，如 `Input` /
`Select` / `Radio` / `DatePicker`）、`componentProps`、`colProps`、`formItemProps`、
`labelMessage`（标题旁出问号气泡）、`hidden`。每个 `field` 都能用同名插槽接管渲染。

`component` 为 `Select` / `Radio` / `Checkbox` 系列且给了 `componentProps.options` 时，
选项由 `useRenderSelect` / `useRenderRadio` / `useRenderCheckbox` 渲染。

> `el-select` 没有默认宽度（`el-input` 有）。查询表单里的下拉必须给
> `style.width`，否则会塌成只露出箭头的 44px —— 仓库里各 `*.data.ts` 的
> `isSearch: true` 项都显式给了 `width`。

## 形态

![Form](./docs/form.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-form` 生成（栅格排版 + 必填标记 + label 说明气泡）。

# FormDialog

把「弹窗 + schema 表单 + 校验 + 新增/修改提交」这一整段收成一个组件。字段仍然由
`FormSchema[]` 描述（通常来自 `useCrudSchemas` 摊平的 `CrudSchema[]`），`FormDialog` 只负责
弹窗生命周期：打开、按 id 回填、校验、按模式调 `create` / `update`、关闭、发 `success`。

```vue
<template>
  <FormDialog
    ref="dialogRef"
    :schema="allSchemas.formSchema"
    :rules="rules"
    :load="tenant.getTenant"
    :create="tenant.createTenant"
    :update="tenant.updateTenant"
    @success="getList"
  />
</template>
<script lang="ts" setup>
import FormDialog from '@ui-kit/components/FormDialog/FormDialog.vue'
import type { FormDialogExpose } from '@ui-kit/components/FormDialog/types'
import type { TenantVO } from '@ui-kit/system-services/system/tenant'
import { resolveSystemServices } from '@ui-kit/system-services/services'

const { tenant } = resolveSystemServices(inject)
const dialogRef = ref<FormDialogExpose<TenantVO>>()
const open = (type: 'create' | 'update', id?: number) => dialogRef.value?.open(type, id)
defineExpose({ open })
</script>
```

`FormDialog` 面向的是**仍有独立 REST 契约**的表单。已经由 `runtime_resource` 元数据接管的
页面（例如邮件账号 / 邮件模板 / 邮件记录）不需要它：那里的字段、校验与提交都由
`@zjarlin/runtime-crud-ui` 的 `RuntimeCrud` 直接解释 `option`，页面本身只剩一行资源编码。

## 省略了什么

调用方不再需要自己维护：

- `dialogVisible` / `dialogTitle` / `formType` / `formLoading` 四个 ref；
- `open()` 里「先开弹窗 → 取详情 → `setValues`」的顺序，以及 `try/finally` 关 loading；
- `submitForm()` 里「校验 → 判 create/update → 提示 → 关闭 → emit('success')」的流程。

它**没有**替你做的事：字段定义、校验规则、接口契约。这三样本来就该在 `*.data.ts` 与
`shared` 里，收进弹窗组件只会把业务语义固化成通用参数。

## 行为约定

- 打开时**先清空** schema 中的所有字段，再写入详情：新增不会带着上一条记录的 `id`，
  修改也不会残留上次编辑的脏值。
- `update` 模式必须同时给 `id` 与 `load`；缺任意一个会退化成新增态（标题也变「新增」），
  不会出现「用户以为在编辑、实际 PUT 一份空表单覆盖原记录」。
- 校验失败不发请求；`validate()` 抛错（Element Plus 的失败形态是 reject）按失败处理。
- 提交成功后才关闭并 `emit('success')`；接口抛错保持弹窗打开，错误提示由传输层统一弹出，
  用户可以直接改完再提交。

| prop             | 类型                                        | 默认    | 说明                                             |
| ---------------- | ------------------------------------------- | ------- | ------------------------------------------------ |
| `schema`         | `FormSchema[]`                              | —       | 表单字段定义                                     |
| `rules`          | `Record<string, unknown>`                   | `{}`    | 表单校验规则                                     |
| `load`           | `(id: number) => T \| Promise<T>`           | —       | 修改态取详情                                     |
| `create`         | `(data: T) => unknown`                      | —       | 新增提交                                         |
| `update`         | `(data: T) => unknown`                      | —       | 修改提交                                         |
| `title`          | `string`                                    | 按模式  | 弹窗标题，缺省取 `action.create` / `action.update` |
| `successMessage` | `string`                                    | 按模式  | 成功提示，缺省取 `common.createSuccess` / `common.updateSuccess` |
| `width`          | `string \| number`                          | `40%`   | 弹窗宽度                                         |
| `labelWidth`     | `string \| number`                          | `auto`  | 表单标签宽度                                     |
| `isCol`          | `boolean`                                   | `false` | 是否套 `ElRow/ElCol` 栅格                        |
| `scroll`         | `boolean`                                   | `false` | 正文是否套滚动容器                               |
| `maxHeight`      | `string \| number`                          | `400px` | `scroll` 打开时的最大高度                        |
| `normalize`      | `(detail: T) => Recordable`                 | —       | 回填前裁剪                                       |
| `toPayload`      | `(data: T) => object`                       | —       | 提交前裁剪（去空串、补派生字段）                 |

| 事件      | 说明                       |
| --------- | -------------------------- |
| `success` | 提交成功后触发，用于刷新列表 |

`expose`：`open(mode, id?)` 与只读的 `visible`。

## 形态

![FormDialog](./docs/form-dialog.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-form-dialog` 生成：真实走了一遍
「打开 → `load` 回填 → 必填校验挂载」，不是手搭的等价模板。

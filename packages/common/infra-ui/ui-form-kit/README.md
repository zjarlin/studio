# ui-form-kit

声明式表单能力。`Form` 按 schema 渲染 Element Plus 表单；`FormDialog` 组合表单与浮层；`Search`、`InputPassword`、`TreeCascader` 是可单独安装的输入控件；`useApiSelect` 把请求客户端适配成选项字段。

```ts
import { Form, useForm } from '@zjarlin/ui-form-kit/form'
import type { FormSchema } from '@zjarlin/ui-foundation/types/schema'
import FormDialog from '@zjarlin/ui-form-kit/form-dialog'
import TreeCascader from '@zjarlin/ui-form-kit/tree-cascader'
```

表单 schema、分页与通用记录类型由 `@zjarlin/ui-foundation/types/schema` 提供。各组件截图与示例在同目录 `README.md` / `docs/`。

## 组件

- [Form](./frontend/form/README.md)
- [FormCreate](./frontend/form-create/README.md)
- [FormDialog](./frontend/form-dialog/README.md)
- [InputPassword](./frontend/input-password/README.md)
- [Search](./frontend/search/README.md)
- [TreeCascader](./frontend/tree-cascader/README.md)

/**
 * `@form-create/element-ui` 的**组件**形状。
 *
 * 这个包的默认导出在类型上是「可调用的工厂 + 若干静态成员」
 * （`FormCreate<...>`），**不是** `DefineComponent`。直接在模板里用
 * `<FormCreate :rule="…" />` 时，vue-tsc 会把一个函数当成函数式组件，
 * 于是 props 被解析成它的第一个参数 —— `rule: FormRule[]`，
 * 模板里那组 props 对象（`modelValue` / `rule` / `option` / `disabled`）
 * 自然「缺 length / pop / push …」而报 TS2345（两个表单控件各一条）。
 *
 * 类型断言放在这里而不是每个 `.vue` 里：这是**一份**关于第三方包形状的判断，
 * 摊到两个文件里就等于两份各自漂移的假设。`FormCreateProps` 是它自己导出的
 * props 形状（`ExtractPropTypes<…>`），所以字段名与可选性仍然由上游维护。
 */
import FormCreateBase from '@form-create/element-ui'
import type { FormCreateProps } from '@form-create/element-ui'
import type { DefineComponent } from 'vue'

export const FormCreate = FormCreateBase as unknown as DefineComponent<FormCreateProps>

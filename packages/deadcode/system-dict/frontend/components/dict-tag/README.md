# DictTag

按字典把值渲染成一个或多个标签，颜色取自字典项的 `colorType`。

```vue
<DictTag type="common_status" :value="row.status" />
<DictTag type="common_status" value="1,0" />   <!-- 分隔符字符串 -->
<DictTag type="common_status" :value="[1, 0]" />
```

`value` 支持数字、布尔、字符串、数组和分隔符字符串；`null` / `undefined` / `''`
以及字典里查不到的值都**不渲染任何标签**，不会出现「有框没字」的空标签。

当字典项的 `cssClass` 是 `#hex` 色值时按该色值渲染并转白字；否则用 `colorType`
（`success` / `warning` / `danger` / `info`；`primary` 与 `default` 按 Element Plus
的默认样式处理）。

> 名字是历史特化名。通用目标名是 `TagList` / `EnumTag`，新增代码不得再在 `common`
> 层引入 `dictType` 这类业务参数；触碰本组件时按 `vue-component-convention.md` 拆成
> 通用组件 + 业务薄包装。

| prop        | 类型                                                       | 默认  | 说明                     |
| ----------- | ---------------------------------------------------------- | ----- | ------------------------ |
| `type`      | `string`                                                   | —     | 字典类型编码             |
| `value`     | `string \| number \| boolean \| unknown[] \| null`          | —     | 要渲染的值               |
| `separator` | `string`                                                   | `,`   | 字符串值的分隔符         |
| `gutter`    | `string`                                                   | `5px` | 多个标签之间的间隔       |

## 形态

![DictTag](./docs/dict-tag.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-dict-tag` 生成；字典数据来自仓库自己的演示种子（`common_status`），`demo_tag_color` 是截图夹具，只为覆盖 `#hex` 底色分支。

> 文档与截图原先在 `studio/packages/common/ui-kit/frontend/components/dict-tag/`。
> 组件本体先一步归到字典域（它读字典 store、渲染字典项的颜色），文档却留在 ui-kit，
> 于是「改组件要改两棵树、删目录会留下孤儿 README」。现在三者（`DictTag.vue` /
> `README.md` / `docs/`）同住本目录，仍然是 ui-kit `component-docs` 门禁检查的
> 「组件单元」形状。

# XButton

带前后图标的按钮，以及它的文字形态 `XTextButton`。

```vue
<XButton title="新增" type="primary" preIcon="ep:plus" @click="create" />
<XButton title="导出" preIcon="ep:download" postIcon="ep:arrow-down" />
<XButton title="删除" type="danger" plain preIcon="ep:delete" />
<XButton title="刷新" circle preIcon="ep:refresh" />
<XTextButton title="查看详情" @click="detail" />
```

`title` 是组件自己的 prop，不会被透传成原生 `title`；其余未消费的 attrs 原样落到
`el-button` 上，所以 `size` / `disabled` / `native-type` 等照常可用。

| prop        | 类型               | 默认  | 说明                    |
| ----------- | ------------------ | ----- | ----------------------- |
| `title`     | `string`           | `''`  | 按钮文字                |
| `type`      | `'' \| primary \| success \| warning \| danger \| info` | `''` | 主题 |
| `preIcon`   | `string`           | `''`  | 前置图标名              |
| `postIcon`  | `string`           | `''`  | 后置图标名              |
| `loading`   | `boolean`          | false | 加载中                  |
| `link`      | `boolean`          | false | 链接式                  |
| `circle`    | `boolean`          | false | 圆形                    |
| `round`     | `boolean`          | false | 圆角                    |
| `plain`     | `boolean`          | false | 朴素                    |

## 形态

![XButton](./docs/x-button.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-x-button` 生成。

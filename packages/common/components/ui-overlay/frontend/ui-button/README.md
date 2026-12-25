# UiButton

无头按钮：props 与Element Plus `ElButton` 对齐，渲染交给当前 UI 皮肤（没换皮肤时就是 `ElButton`）。

```vue
<UiButton type="primary" :disabled="loading" @click="save">保存</UiButton>
<UiButton link type="primary" @click="open">编辑</UiButton>
```

| prop        | 类型                                                                   | 默认      | 说明                 |
| ----------- | ---------------------------------------------------------------------- | --------- | -------------------- |
| `type`      | `'' \| primary \| success \| warning \| danger \| info`                | `''`      | 主题                 |
| `size`      | `'small' \| 'default' \| 'large'`                                      | `default` | 尺寸                 |
| `loading`   | `boolean`                                                              | false     | 加载中               |
| `disabled`  | `boolean`                                                              | false     | 禁用                 |
| `text`      | `boolean`                                                              | false     | 文字按钮             |
| `link`      | `boolean`                                                              | false     | 链接按钮             |
| `plain`     | `boolean`                                                              | false     | 朴素按钮             |
| `round`     | `boolean`                                                              | false     | 圆角                 |
| `circle`    | `boolean`                                                              | false     | 圆形                 |
| `nativeType`| `'button' \| 'submit' \| 'reset'`                                      | `button`  | 原生 `type`          |
| `icon`      | `Component`                                                            | —         | 前置图标组件         |
| `title`     | `string`                                                               | `''`      | 按钮文字（缺省用插槽）|

没有截图：无头组件本身不产出像素，外观跟随当前皮肤。

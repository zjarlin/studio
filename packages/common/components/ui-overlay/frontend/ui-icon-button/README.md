# UiIconButton

无头图标按钮：`UiTooltip` 包一层 `UiButton` 圆形图标按钮。用 `h()` 直接透传 attrs / slots，只补圆形图标与「提示文字即无障碍名称」两项默认行为。视觉由当前 UI 皮肤决定，无头层不直接依赖任何视觉库。

```vue
<UiIconButton :icon="QuestionFilled" content="函数帮助" size="small" @click="toggleHelp" />
<UiIconButton class="form-help-btn" :icon="QuestionFilled" :content="t('scada.expressionHelpTitle')" @click.stop />
```

| prop        | 类型                       | 默认    | 说明                                       |
| ----------- | -------------------------- | ------- | ------------------------------------------ |
| `icon`      | `Component \| string`      | —       | 按钮图标                                   |
| `content`   | `string`                   | `''`    | 悬浮提示文字，同时作为 `aria-label` 缺省值 |
| `placement` | `string`                   | `top`   | 提示浮层方位                               |
| `pressed`   | `boolean`                  | false   | 切换型按钮的选中态（`aria-pressed`）       |

其余属性（`size`、`type`、`disabled`、`loading`、`class`、`@click` 等）原样透传给 `UiButton`。

没有截图：无头组件本身不产出像素，外观跟随当前皮肤。

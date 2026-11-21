# Editor

wangEditor 富文本编辑器。语言与上传令牌走宿主端口，包内不读应用壳的 store。

```vue
<Editor v-model="form.content" height="400px" />
```

| prop           | 类型                       | 默认            | 说明                     |
| -------------- | -------------------------- | --------------- | ------------------------ |
| `modelValue`   | `string`                   | `''`            | HTML                     |
| `editorId`     | `string`                   | `wangeEditor-1` | 编辑器实例 id            |
| `height`       | `number \| string`         | `500px`         | 编辑区高度               |
| `readonly`     | `boolean`                  | false           | 只读                     |
| `editorConfig` | `Partial<IEditorConfig>`   | —               | 透传给 wangEditor 的配置 |

语言取 `getLocale()`，上传地址取 `getUploadUrl()`（即宿主 `apiBase` 下的
`/infra/file/upload`），租户与刷新令牌都由宿主端口提供。编辑器实例用 `shallowRef`
保存并在 `onBeforeUnmount` 销毁 —— wangEditor 不允许把实例放进深层响应式对象。

编辑区高度建议 ≥ 300px：低于该值时 wangEditor 会在控制台警告 modal / hoverbar 可能定位异常。

## 形态

![Editor](./docs/editor.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-editor` 生成。

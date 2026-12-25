# UiDialog

无头弹窗。受控状态、关闭事件、头部/正文/底部插槽与皮肤无关，实际 DOM 由当前 UI 皮肤的 `Dialog` 实现提供。

```vue
<UiDialog v-model="visible" title="编辑" width="560px">
  <EditForm />
  <template #footer="{ close }">
    <UiButton @click="close">取消</UiButton>
    <UiButton type="primary" @click="save">保存</UiButton>
  </template>
</UiDialog>
```

props 与 Element Plus `ElDialog` 的常用受控能力对齐，包括 `modelValue`、`title`、`width`、`fullscreen`、
`appendToBody`、`closeOnClickModal`、`closeOnPressEscape`、`showClose`、`destroyOnClose`、`beforeClose`。
皮肤切换后，已打开的弹窗也会解析到新皮肤的 `Dialog` 实现。

没有截图：无头组件本身不产出像素，外观跟随当前皮肤。

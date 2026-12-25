# UiDrawer

无头抽屉。受控状态、方向、尺寸与插槽构成稳定接口，视觉与动画由当前 UI 皮肤的 `Drawer` 实现提供。

```vue
<UiDrawer v-model="visible" title="筛选" direction="rtl" size="420px">
  <FilterForm />
  <template #footer>
    <UiButton @click="visible = false">取消</UiButton>
    <UiButton type="primary" @click="apply">应用</UiButton>
  </template>
</UiDrawer>
```

props 与 Element Plus `ElDrawer` 的常用受控能力对齐，包括 `modelValue`、`title`、`direction`、`size`、
`withHeader`、`appendToBody`、`closeOnClickModal`、`closeOnPressEscape`、`showClose` 与 `beforeClose`。

没有截图：无头组件本身不产出像素，外观跟随当前皮肤。

# Auth

权限门。不满足时不渲染默认插槽，`fallback` 插槽才会出现。

```vue
<Auth permi="system:user:create">
  <el-button>新增</el-button>
</Auth>

<Auth :permi="['system:user:create', 'system:user:update']">
  <el-button>保存</el-button>
  <template #fallback>没有编辑权限</template>
</Auth>
```

**为什么不用 `v-hasPermi` 指令：** 运行期指令只能 `display: none`，此时子组件已经 setup、
`onMounted` 里的请求已经发出去了。插槽在父组件里是「函数」而不是已创建的 vnode，
本组件不渲染 `<slot>`，函数就不会被调用，子组件连 setup 都不会跑。要「看不到也不请求」，
只能用这个组件或 `v-if`。

`permi` 与 `role` 同时出现时两者都要满足；各自内部是「任一命中」。判定走宿主的
权限端口（`@ui-kit/host` 的 `allows()`），未注入权限提供者时一律拒绝。

| prop    | 类型                 | 默认 | 说明                           |
| ------- | -------------------- | ---- | ------------------------------ |
| `permi` | `string \| string[]` | —    | 需要的权限码，任一命中即放行   |
| `role`  | `string \| string[]` | —    | 需要的角色，任一命中即放行     |

| 插槽       | 说明                     |
| ---------- | ------------------------ |
| `default`  | 有权限时渲染             |
| `fallback` | 无权限时渲染（可为空）   |

## 形态

有 `demo:allow` 时渲染插槽内容（左）；不满足时插槽内容**不创建**，只剩 fallback（右）。

![Auth 有权限](./docs/auth.png)

![Auth 无权限](./docs/auth-denied.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-auth ui-auth-denied` 生成（权限夹具放行 `demo:allow`，其余拒绝）。

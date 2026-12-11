# 个人中心多文件源码图元

这个源码包把个人中心页面包 `@zjarlin/system-user-profile-ui` 与受控组件外壳迁入 Canvas。入口 `Main.vue` 只通过
`globalThis.scada` 的宿主接口读取资料、读取权限、上传头像、保存资料和修改密码，不接触访问令牌、
`localStorage` 或任意 URL。`@element-plus/icons-vue` 固定为 `2.3.1`，编译时由宿主下载并静态内联。

参与编译的文件：

```text
Main.vue
api/profile.ts
components/AppIcon.vue
components/PasswordEditor.vue
components/ProfileEditor.vue
components/ProfileState.vue
components/ProfileSummary.vue
data/profile.ts
styles/profile.css
```

接口资产：

| 功能 | code | 方法 |
|---|---|---|
| 读取资料 | `page_api_7d99c3fec2169696c7e3` | GET `/system/user/profile/get` |
| 读取权限 | `page_api_0a36a5119818202dee10` | GET `/system/auth/get-permission-info` |
| 上传头像 | `page_api_07bf0a60bd2125c436e2` | POST multipart `/infra/file/upload` |
| 保存资料 | `page_api_3153e05ddfb1a9caeb3d` | PUT `/system/user/profile/update` |
| 修改密码 | `page_api_27a2a0246513954b8ac6` | PUT `/system/user/profile/update-password` |

头像请求体按真实后端契约包含 `file` 和 `directory=avatar`。保存资料成功后强制再次读取资料，
避免昵称或头像显示缓存中的旧值。加载、空数据、错误和重试均有独立状态。图元卸载、画布停用或
会话身份变化时，宿主会取消所有在途请求并销毁旧 iframe；组件自身也会拒绝卸载后的迟到响应。

本源码包不再有对应的 `v-meta` 页面：组态侧原 `/profile` 菜单（`scada:page:profile:view`）已随页面退役
（`V20270138_100000__retire_scada_profile_menu.sql`），个人中心固定路由仍是宿主 `ui/src/host/routing/index.ts` 的
`/user/profile`（`@zjarlin/system-user-profile-ui`）。本目录现在只作为编译器与 `verify-profile-canvas.mjs`
的夹具；图元资产跨租户共享，是否可见只由角色菜单授权决定。

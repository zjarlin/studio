# 侧栏菜单快捷管理（共享件）

平台管理员可以在侧栏菜单项上右键，直接编辑菜单、新建同级或子菜单，不必先绕到
「系统管理 → 视图管理」再找那一行。实现放在 system 页面包内，任何使用
`@ui-kit/components/NavigationMenu` + 系统菜单接口的宿主都能直接装配。

## 宿主端口（共享层不碰接口、权限源与路由）

```ts
const {
  visible, x, y, items,      // 交给 <SidebarContextMenu> 的展示状态
  open, close, handleSelect, // 右键命中、关闭、菜单项命令
  handleSaved                // 交给宿主菜单表单的 @success
} = useSidebarMenuAdmin({
  onEditMenu: (menuId) => formRef.value?.open('update', menuId),
  onCreateMenu: (parentId) => formRef.value?.open('create', undefined, parentId),
  onSaved: () => refreshNavigation() // 宿主自己的刷新：重取快照 / 重拉导航树
})
```

- **权限**走 `@ui-kit/host` 的 `checkPermi`（编辑 `system:menu:update`、新建
  `system:menu:create`），不使用任何壳的 `@/utils/permission`；两个权限都没有时不弹菜单。
- **菜单身份**由宿主导航树塞进 `NavigationItem.data`（`SidebarMenuRef`：
  `menuId/menuType/menuParentId`）。静态路由没有身份，右键不出现管理动作。
- **表单**由宿主注入：本模块只发 `menuId` / `parentId`，不 import 具体表单，
  视图管理的同一张 `MenuForm.vue` 仍是唯一编辑器。
- **刷新**由宿主注入：`onSaved` 之后各宿主按自己的数据通道刷新
  （iot-platform 重取权限快照并重建动态路由，water-treatment 重拉导航树）。

`SidebarContextMenu.vue` 是纯展示件：定位、Esc 关闭、把命令键交回宿主，
不访问接口、权限或路由。

## 装配

```vue
<NavigationMenu :items="items" @select="..." @contextmenu="openContextMenu" />
<SidebarContextMenu
  :visible="visible" :x="x" :y="y" :items="items"
  @select="handleSelect" @close="close"
/>
<MenuForm ref="formRef" @success="handleSaved" />
```

## 直接拖拽排序

`useSidebarMenuSort(onSaved)` 提供 `canDrag`、`canDrop`、`move`，接到 `NavigationMenu`。
沿用 `system:menu:update` 权限，只接受同级前后移动，通过 `PUT /system/menu/move`
保存后调用宿主刷新。保存期间禁止重入，失败保留原顺序并提示重试。

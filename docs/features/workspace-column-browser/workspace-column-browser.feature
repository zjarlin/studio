@workspace @explorer @owner-canvas @implemented-unverified
Feature: 工作台双栏导航
  第一栏是根（画面 / 图元工坊 / 接口库），第二栏起是 Finder 分栏。
  目录由用户维护并跟租户布局落库；条目始终来自资产库，目录只存引用。

  Rule: 分栏结构可读、选中可还原
    Scenario: E1.1 三个根与首屏选中
      Given 宿主提供 drawing / views / workshop 工具
      When 打开工作台且当前画面为 v1
      Then 图标栏出现画面、图元工坊、接口库三个按钮
      And 画面根的 v1 行带 data-selected="true"
      And editor 为 unsupported 的画面行带 aria-disabled="true"

    Scenario: E1.2 点目录展开下一栏
      Given 画面根存在目录"配电"且画面 v2 归属于它
      When 用户点选"配电"行
      Then 右侧新增 depth=1 的栏
      And v2 出现在该栏中
      # 证据：`npm run test:workspace-explorer:browser`

    Scenario: E1.3 外部选中还原路径
      Given 用户已点开多个目录
      When 宿主把 selectedViewId 改成另一张画面
      Then 分栏按该画面的 placement 重新展开目录链
      And 用户自己点目录不触发这条重算
      # 证据：`node --test studio/packages/biz/scada-ui/frontend/workspace/explorer-tree.test.mjs`

  Rule: 目录由用户维护，删目录不删内容
    Scenario: E2.1 新建根目录与子目录
      Given 当前根为画面且用户有管理权限
      When 点击"新建目录"并输入"新目录"
      Then 整棵树通过 update:tree 回传宿主
      And 新目录立刻展开为下一栏，便于继续建子目录

    Scenario: E2.2 同级重名被拒绝
      Given 同一父目录下已有"配电"
      When 再建一个同名目录
      Then 对话框显示"同级已有同名目录"
      And 不发出 update:tree
      # 证据：`node --test studio/packages/biz/scada-ui/frontend/workspace/explorer-tree.test.mjs`

    Scenario: E2.3 重命名只改名字
      Given 目录"新目录"下有条目
      When 重命名为"配电二"
      Then placement 与之前完全一致
      And 只有该目录的 name 改变

    Scenario: E2.4 删除目录把子项提升到上一级
      Given 根目录"泵组"里放着图元 pump
      When 确认删除"泵组"
      Then pump 回到根层（图元根下按分类重新出现）
      And tree.placement.symbols.pump 不再存在

    Scenario: E2.5 移动条目写回归属
      Given 图元根存在目录"泵组"
      When 对图元 pump 选择"移动到目录…"并选"泵组"
      Then placement.symbols.pump 等于该目录 id
      And 分栏把 pump 渲染在"泵组"栏内

  Rule: 目录只存引用，加载必须容错
    Scenario: E3.1 保存到 layout.explorer
      Given 用户改了目录或条目归属
      When 600ms 内没有新的改动
      Then 以 save-explorer 动作把 `{ version, folders, placement }` 写回图纸布局
      And 不触发图纸内容保存

    Scenario: E3.2 脏布局不阻塞打开
      Given layout.explorer 缺字段、目录 id 重复或名字为空
      When 工作台读取该布局
      Then normalizeExplorerTree 退回空树或丢弃非法节点
      And 合法节点保持原有层级

    Scenario: E3.3 能力门控
      Given 宿主把 apiLibrary 设为 false
      Then 接口根按钮置灰且不可选中
      And 图元/接口条目不发起资产读取

  Rule: 窄屏退回页签
    Scenario: E4.1 窄屏不渲染双栏
      Given 视口宽度小于等于 767px
      When 打开工作台
      Then 左侧双栏隐藏
      And 顶部紧凑页签接管画面/图元工坊/接口库切换
      # 证据：`npm run test:workspace-explorer:browser`

## 验收证据（一次跑完）

```bash
cd ui && npm run test:workspace-explorer:types && npm run test:workspace-explorer:browser
node --test studio/packages/biz/scada-ui/frontend/workspace/explorer-tree.test.mjs
node --test studio/packages/common/column-browser/frontend/columns.test.mjs
```

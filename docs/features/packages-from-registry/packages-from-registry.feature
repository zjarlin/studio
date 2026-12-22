# language: zh-CN
@owner-zjarlin
功能: studio 包发布到中央仓库，解耦 monorepo
  状态: 未实施（2026-12-22 立项）。以下 Then 全部是**待验判据**，任何场景在拿到真跑证据前不得标 @done。
  背景: 底座镜像现在靠命名构建上下文复制 packages/ 子树、让 packages/plugin-foundation/std-studio
    自成 workspace 根，因此与 verify 用了两份不同的锁；把包发布到 npm 公开 scope @zjarlin 同时消掉
    「两份锁」与「宿主必须连 monorepo 一起检出」两个问题。现状数字（83 包 / 77 private / 5 个有 build /
    53 个含 workspace:* 内部依赖）见同目录 README.md 的实测表。

  规则: 稳定判据先于发布

    场景: 1 叶子包能在工作区外冷装并构建
      假如 一个候选包已列进发布序列
      当 把它的清单与源码拷到 /tmp，只装 registry 依赖并运行 build 与 test
      那么 两条命令退出码均为 0
      并且 安装过程不出现 workspace: 或 catalog: 协议解析错误

    场景: 2 发布清单里没有未展开的协议
      假如 候选包的 peerDependencies 或 dependencies 含 catalog: 或 workspace:
      当 走发布流程生成 tarball 并读取其中的 package.json
      那么 该字段不出现 "catalog:" 或 "workspace:" 字面量
      # 推理：实测 2026-12-22 用 npm 10.9.9 直接 npm pack，element-picker 的 peerDependencies.vue
      # 仍是 "catalog:peer"；所以本场景在补上展开步骤之前预期为红。

  规则: 版本与 tag 一一对应

    场景: 3 tag 与 package.json 版本不一致时拒绝发布
      假如 包的 version 是 0.2.1
      当 推送 tag element-picker-v0.2.0
      那么 发布作业在 Resolve package 步骤失败，registry 上不产生新版本

  规则: 逐层发布不破坏仓内开发

    场景: 4 每次发布后仓内形态仍全绿
      假如 某一层包已发布到 registry，清单里的内部依赖仍是 workspace:*
      当 在仓根跑 bun run check
      那么 类型检查、单测与生产构建全绿

  规则: 消费侧切换以 registry-only 构建为判据

    场景: 5 镜像不再需要 packages 子树上下文
      假如 Dockerfile 与 deploy-ci.sh 已去掉 --build-context studio-packages
      当 在 CI 里只 checkout std-studio 目录构建镜像并启动
      那么 镜像构建成功
      并且 /api/about 返回的 commit 等于本次提交的短 SHA

    场景: 6 切换可回滚
      假如 registry-only 构建失败
      当 revert「宿主 workspaces 与 Dockerfile 改动」那一个提交，并把 STUDIO_IMAGE 切回切换前的 tag
      那么 docker compose up -d --wait 成功，/api/about 的 commit 等于旧 tag 对应的提交
# Web UI Build

为 Studio 的 Web 资源构建插件提供 pnpm 执行、目录复制和 catalog 约定文件打包能力。

同一 pnpm 工作区的依赖安装和 UI 构建由 `build/pnpm-build.lock` 串行保护，覆盖独立插件进程与类加载器，避免构建期间被另一个安装过程改写 `node_modules`。

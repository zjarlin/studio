# Snap7 本机库

Snap7 1.4.2（LGPL-3.0），JNA 直接加载。仅分发动态库，不包含或执行 Python。binary manifest.json 记录下载归档及单个文件的 SHA-256。

二进制取自 python-snap7 2.1.0 官方 wheel 的 snap7/lib 目录。该发布项目的构建流程从 [Snap7 1.4.2 完整源码](https://sourceforge.net/projects/snap7/files/1.4.2/snap7-full-1.4.2.7z/download) 编译本机库；[构建定义](https://github.com/gijzelaerr/python-snap7/tree/2.1.0/.github) 包含平台 makefile 与构建步骤。只提取 libs，不使用 Python 包。

- macOS universal2：x86_64 / arm64。
- Linux glibc 2.28+：x86_64 / aarch64；不适用于 Alpine musl。
- Windows x86_64。

本机 macOS arm64 有真实协议验收；其他架构仅打包，需在目标平台验收。JNI/JNA 本机库不能声称纯 Java 或跨平台无条件可用。

源码及修改/重建方法以上游完整源码和构建定义为准；使用者可将重建动态库替换相同资源再打包。COPYING 与 COPYING.LESSER 随包提供，保留 Snap7 原作者 Davide Nardella 的许可。应用启动不会下载源码或二进制。

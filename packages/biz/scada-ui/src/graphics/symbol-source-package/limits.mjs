// 编译输入与最终 HTML 分别有界；保存仍独立受后端 4 MiB 资产边界约束。
export const SOURCE_COMPILE_LIMITS = Object.freeze({ htmlBytes: 3145728, npmBytes: 3145728 })

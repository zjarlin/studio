/**
 * wangEditor 自定义插入回调的签名（`customInsert(res, insertFn)` 的第二个参数）。
 *
 * 上传接口把「插入什么」与「怎么插」分开：node 自己决定 `alt` / `href`，
 * 编辑器只提供这个写入钩子，所以它必须由调用方声明，不能内联在模板配置里。
 */
export type EditorInsertFn = (url: string, alt: string, href: string) => void

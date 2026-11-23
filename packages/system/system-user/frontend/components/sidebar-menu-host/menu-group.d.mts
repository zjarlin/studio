/** 对话框里「不分组 / 主类目」这一项的 id。 */
export declare const ROOT_GROUP_ID: 'root'

/** 运行期资源缺省挂靠的目录名。 */
export declare const DEFAULT_RESOURCE_PARENT: string

/** 一段分组地址是否可用；可用返回 `null`，否则返回错误文案。 */
export declare function groupPathError(segment: string): string | null

/** 一段分组地址 → 根目录 path（以 `/` 开头）。 */
export declare function toRootPath(segment: string): string

/**
 * 把运行期资源的 `definition` 文本改成挂在 `parentName` 目录下。
 * 传空名等于摘掉 `menu.parent`。非法 JSON / 非对象定义会抛错。
 */
export declare function applyGroupToDefinition(
  definitionText: string,
  parentName: string | null | undefined
): string

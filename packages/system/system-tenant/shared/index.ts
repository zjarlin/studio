/**
 * 租户切换器的数据契约。
 *
 * 顶栏选择器只消费 `id` / `name` 两个字段，但它是「租户」这个业务对象的视图，
 * 归 `shared` 而不是留在页面里：宿主做多租户代访问时需要同一份形状。
 */
export interface TenantOption {
  id: string
  name: string
}

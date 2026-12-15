/** 设备端口引用：设备标识 + 端口标识。 */
export interface PortRef {
  equipment: string
  port: string
}

/** TransformControls 的三种模式；`none` 表示不出现操作柄。 */
export type TransformMode = 'translate' | 'rotate' | 'none'

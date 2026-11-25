// 工艺管线路由：把端口连接编译为带竖管与横管的正交折线。
// 返回绝对坐标点序列；不依赖 Three.js，便于独立测试。
import { portWorldPosition, IndustrialSceneError } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'

const DEFAULT_RACK_RISE = 1.5
// 管道在竖直段钻入池壁/设备时使用的竖管高度余量。
const VERTICAL_RISE = 0.8
const MIN_SEPARATION = 0.6

// 生成一条管线的路由点：起点端口 → 竖管抬升 → 横管 → 竖管下降 → 终点端口。
export function routePipeline(document, pipeline) {
  const fromEquipment = document.equipment.find((item) => item.id === pipeline.from.equipment)
  const toEquipment = document.equipment.find((item) => item.id === pipeline.to.equipment)
  if (!fromEquipment || !toEquipment) {
    throw new IndustrialSceneError('pipeline', `${pipeline.id}.equipment`)
  }
  const start = portWorldPosition(fromEquipment, pipeline.from.port)
  const end = portWorldPosition(toEquipment, pipeline.to.port)
  const points = [start]
  // 显式折点按用户给定坐标连接；只有自动布线才插入管廊高度。
  const waypoints = pipeline.waypoints ?? []
  if (waypoints.length > 0) {
    for (const waypoint of waypoints) {
      points.push([waypoint[0], waypoint[1], waypoint[2]])
    }
    points.push([...end])
    return compactPoints(points)
  }
  const rack = pipeline.rack ?? Math.max(start[1], end[1]) + DEFAULT_RACK_RISE
  // 起点竖管：先到管廊高度，再水平走线。
  if (Math.abs(rack - start[1]) > 0.001) {
    points.push([start[0], rack, start[2]])
  }
  const midX = (start[0] + end[0]) / 2
  // 横管默认沿 X 向取中点，避免斜穿池体；斜管只用于显式 waypoint 路径。
  if (Math.abs(end[0] - start[0]) > MIN_SEPARATION) {
    points.push([midX, rack, start[2]])
    points.push([midX, rack, end[2]])
  } else if (Math.abs(end[2] - start[2]) > MIN_SEPARATION) {
    points.push([start[0], rack, end[2]])
  }
  if (Math.abs(rack - end[1]) > 0.001) {
    points.push([end[0], rack, end[2]])
  }
  points.push([...end])
  return compactPoints(points)
}

// 去掉相邻重复点（例如端口与竖管同高时），保证折线没有退化段。
function compactPoints(points) {
  const result = []
  for (const point of points) {
    const previous = result[result.length - 1]
    if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1], point[2] - previous[2]) >= 0.001) {
      result.push(point)
    }
  }
  return result
}

// 批量路由：输入场景，返回 { id, points, medium, diameter } 数组。
export function routeAllPipelines(document) {
  return document.pipelines.map((pipeline) => ({
    id: pipeline.id,
    medium: pipeline.medium,
    diameter: pipeline.diameter,
    points: routePipeline(document, pipeline)
  }))
}

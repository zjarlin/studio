# 告警看板图元

图库「告警看板」包含统计卡、告警信息表、设备排名、趋势柱图以及整套组合看板。
全部通过模板生成 Canvas 路径和文字；选中实例后在属性面板配置颜色、标题、数量和趋势值。
组合面板的三张卡分别配色，其余面板背景独立，文字、分隔线、柱条与进度颜色共用。
配置随图纸保存，各实例互不影响。进度限定在 0–100%，趋势负数按 0 绘制，纵轴随最大值缩放。

初始数字是参考图的示例值。告警表提供空态布局；周期选项只控制展示选中态，不请求后端数据。
要呈现实时告警列表或按周期取数，需要另行接入数据源。

验证（在构建机执行）：仓库根运行 `node --test studio/packages/biz/scada-widgets/frontend/plugins/alarm-dashboard/alarm-dashboard.test.mjs`；
`ui` 目录运行 `npm run test:alarm-dashboard:browser`。浏览器验证支持 `CHROMIUM_PATH`，截图与断言记录输出到 `ui/artifacts/alarm-dashboard/`。

/**
 * AG Grid 运行时模块注册。
 *
 * AG Grid 33 起把社区功能拆成模块：**不注册就不生效，而且不报错**。
 * `ag-grid-vue3` 只负责把 gridOptions 传给内核，不会替业务注册模块。
 *
 * 症状极隐蔽：表格照常渲染、行数据看得见，但双击单元格不出现编辑器、
 * 行选择与 `refreshCells()` 全部静默失效 —— 现场的表现就是「表格不能输入」。
 * 控制台只有 `AG Grid: error #200 ... moduleName=RowSelection/RenderApi` 这类
 * 少一行模块名的提示，很容易被当成噪音忽略。
 *
 * 这里一次性注册 AllCommunityModule；模块注册是幂等的，多个网格共用同一份。
 */
import { AllCommunityModule, ModuleRegistry } from 'ag-grid-community'

ModuleRegistry.registerModules([AllCommunityModule])

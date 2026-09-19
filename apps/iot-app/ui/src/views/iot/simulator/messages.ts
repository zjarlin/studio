import { useI18n } from 'vue-i18n'
const zh = {
  writeAddress: '指令主题 / 字段', publishInterval: '发布周期 (ms)', retained: '保留遥测', messageHint: '模拟器包含本地 Broker 和虚拟设备。0 表示仅改值发布；指令发布确认仅表示 Broker 接收，请以遥测回读为准。保留消息不作为设备在线依据。', published: '指令已发布，请核对下方遥测回读', protocol: '协议', host: '监听地址', port: '端口', unit: '从站号', automatic: '0 自动分配', template: '点位模板',
  add: '添加点位', save: '保存配置', reload: '重新加载', start: '启动模拟器', stop: '停止模拟器',
  row: '行号', key: '点位标识', name: '名称 / 含义', description: '补充说明', address: '协议地址', type: '数据类型',
  initial: '初始值', writable: '客户端可写', remove: '删除', live: '服务端当前值', editValue: '待写值',
  serverUpdate: '服务端改值', clientWrite: '客户端写入', read: '客户端读取', refresh: '刷新状态',
  server: '服务端点位配置', running: '运行中', stopped: '已停止', endpoint: '客户端连接地址',
  client: '客户端读写验证', quality: '质量', value: '读取值', error: '错误', history: '运行记录', time: '时间', kind: '操作', payload: '内容',
  saved: '配置已保存', updated: '服务端值已更新', wrote: '写入完成并已回读', uncertain: '写入未确认，请检查结果并回读，勿自动重试',
  unsaved: '配置有未保存修改', leave: '离开将放弃未保存的配置。', confirm: '放弃修改', cancel: '继续编辑',
  native: 'OPC UA 方法与事件', actions: '方法配置（JSON 数组）', events: '事件配置（JSON 数组）',
  method: '方法标识', args: '输入参数（JSON 数组）', invoke: '客户端调用方法', event: '事件标识', fields: '事件字段（JSON 对象）', emit: '服务端发出事件',
  invalid: '请输入有效的 JSON', import: '导入配置', export: '导出配置', file: '配置文件',
  hint: '服务端改值模拟现场信号；客户端写入通过真实协议连接。只读点也允许从服务端更新。',
  noPoints: '请先配置点位', activeLock: '运行中仅可调整实时值；修改地址、类型或初始值前请停止模拟器。',
}
const en: Record<keyof typeof zh, string> = {
  writeAddress:'Command topic / field',publishInterval:'Publish interval (ms)',retained:'Retain telemetry',messageHint:'Includes a local broker and virtual device. 0 publishes on change only. Broker acknowledgment does not confirm device execution; verify telemetry. Retained messages do not prove device liveness.',published:'Command published; verify telemetry below',protocol:'Protocol',host:'Listen host',port:'Port',unit:'Unit ID',automatic:'0 assigns a port',template:'Point template',add:'Add point',save:'Save configuration',reload:'Reload',start:'Start simulator',stop:'Stop simulator',row:'Row',key:'Point key',name:'Name / meaning',description:'Description',address:'Protocol address',type:'Data type',initial:'Initial value',writable:'Client writable',remove:'Delete',live:'Server value',editValue:'Value to write',serverUpdate:'Update server',clientWrite:'Client write',read:'Client read',refresh:'Refresh status',server:'Server points',running:'Running',stopped:'Stopped',endpoint:'Client connection',client:'Client verification',quality:'Quality',value:'Read value',error:'Error',history:'Run log',time:'Time',kind:'Operation',payload:'Content',saved:'Configuration saved',updated:'Server updated',wrote:'Write completed and read back',uncertain:'Write unconfirmed. Read back before proceeding; do not retry automatically.',unsaved:'Unsaved configuration',leave:'Leave and discard changes?',confirm:'Discard',cancel:'Keep editing',native:'OPC UA methods and events',actions:'Methods (JSON array)',events:'Events (JSON array)',method:'Method key',args:'Arguments (JSON array)',invoke:'Client invoke',event:'Event key',fields:'Event fields (JSON object)',emit:'Emit server event',invalid:'Enter valid JSON',import:'Import configuration',export:'Export configuration',file:'Configuration file',hint:'Server updates simulate field signals. Client writes use the real protocol. Read-only points can still be updated by the server.',noPoints:'Configure points first',activeLock:'Stop the simulator before changing addresses, types or initial values.',
}
export const useSimulatorMessages = () => useI18n({ useScope: 'local', messages: { 'zh-CN': zh, en } })

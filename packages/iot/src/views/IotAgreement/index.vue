<template>
  <div class="agreement-page">
    <!-- 页面头部：标题说明 + 全局启停 -->
    <div class="agreement-header">
      <div class="header-text">
        <h2 class="header-title">协议服务</h2>
        <p class="header-desc">点击「一键启动」即可使用默认配置启动协议</p>
      </div>
      <div class="header-actions">
        <el-button type="primary" @click="startAll">
          <Icon icon="ep:video-play" class="mr-5px" />全部启动
        </el-button>
        <el-button type="warning" @click="stopAll">
          <Icon icon="ep:video-pause" class="mr-5px" />全部停止
        </el-button>
      </div>
    </div>

    <!-- 协议卡片：默认配置清单，启动状态只在本页维护 -->
    <div class="agreement-grid">
      <el-card
        v-for="protocol in protocols"
        :key="protocol.key"
        class="protocol-card"
        shadow="hover"
      >
        <div class="card-head">
          <span class="protocol-icon" :style="{ background: protocol.color }">
            <Icon :icon="protocol.icon" />
          </span>
          <span class="protocol-name" :title="protocol.name">{{ protocol.name }}</span>
          <span class="status" :class="protocol.running ? 'is-running' : 'is-stopped'">
            <i class="status-dot"></i>{{ protocol.running ? '运行中' : '已停止' }}
          </span>
        </div>

        <p class="protocol-desc">{{ protocol.description }}</p>

        <!-- <div class="card-foot">
          <span class="address">
            <template v-if="protocol.address">
              <span class="address-label">端口</span>
              <span class="address-value">{{ protocol.address }}</span>
            </template>
            <span class="kind">{{ protocol.kind }}</span>
          </span>
          <span class="card-actions">
            <el-button
              v-if="protocol.running"
              size="small"
              type="warning"
              @click="stopProtocol(protocol)"
            >
              停止
            </el-button>
            <el-button v-else size="small" type="primary" @click="startProtocol(protocol)">
              启动
            </el-button>
            <el-button size="small" @click="openPending(protocol, '高级配置')">高级配置</el-button>
            <el-button size="small" @click="openPending(protocol, '诊断')">诊断</el-button>
            <el-button size="small" link type="primary" @click="openPending(protocol, '详情')">
              详情
            </el-button>
          </span>
        </div> -->
      </el-card>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ElMessage } from 'element-plus'

defineOptions({ name: 'IotAgreement' })

/** 协议服务卡片：静态默认配置，不含后端调用 */
interface AgreementProtocol {
  key: string
  name: string
  icon: string
  /** 图标底色，与协议品牌色一致 */
  color: string
  description: string
  /** 监听端口或设备地址；客户端模式没有本地端口 */
  address?: string
  /** 端口类型徽标：TCP / RTU / Server / Broker / Client */
  kind: string
  running: boolean
}

const protocols = ref<AgreementProtocol[]>([
  {
    key: 'modbus-tcp',
    name: 'Modbus TCP',
    icon: 'ep:connection',
    color: '#7c3aed',
    description:
      'Modbus TCP/IP 协议，工业自动化最广泛使用的通信协议，基于 TCP，主从架构，功能码 01-06 覆盖线圈/寄存器读写',
    address: '502',
    kind: 'TCP',
    running: true
  },
  {
    key: 'modbus-rtu',
    name: 'Modbus RTU',
    icon: 'ep:link',
    color: '#2563eb',
    description:
      'Modbus RTU 协议，RS-485 串行总线工业通信协议，二进制帧格式，CRC16 校验，适用于远距离、高干扰工业环境',
    address: '/dev/ttyUSB0',
    kind: 'RTU',
    running: true
  },
  {
    key: 'opc-ua',
    name: 'OPC-UA',
    icon: 'ep:share',
    color: '#059669',
    description:
      'OPC-UA 统一架构（OPC UA），工业 4.0 标准互联协议，面向对象信息建模，支持安全证书认证和加密通信，跨平台互操作',
    address: '4840',
    kind: 'Server',
    running: true
  },
  {
    key: 'opc-ua-client',
    name: 'OPC-UA 客户端',
    icon: 'ep:monitor',
    color: '#0d9488',
    description: 'OPC-UA 客户端模式（可选外部 OPC-UA 服务器），读写节点数据，支持断线自动重连',
    kind: 'Client',
    running: false
  },
  {
    key: 'siemens-s7',
    name: 'Siemens S7',
    icon: 'ep:cpu',
    color: '#db2777',
    description:
      '西门子 S7 通信协议，S7-1200/1500/300/400 PLC 原生协议，基于 ISO-on-TCP（RFC 1006），支持 DB/M/S/D 区域寻址',
    address: '102',
    kind: 'Server',
    running: true
  },
  {
    key: 'omron-fins',
    name: 'Omron FINS',
    icon: 'ep:odometer',
    color: '#ea580c',
    description:
      '欧姆龙 FINS 工业自动化网络协议，CJ/CP/NJ/NX 系列 PLC 通信协议，支持 CIO/DM/WR 内存区域寻址',
    address: '9600',
    kind: 'Server',
    running: true
  },
  {
    key: 'mitsubishi-mc',
    name: 'Mitsubishi MC',
    icon: 'ep:grid',
    color: '#6d28d9',
    description:
      '三菱 MC 协议（MC/MELSEC 3E/4E），Q/L/FX 系列 PLC 以太网通信，支持位/字读写，二进制/ASCII 帧格式',
    address: '5000',
    kind: 'Server',
    running: true
  },
  {
    key: 'mqtt',
    name: 'MQTT',
    icon: 'ep:chat-dot-round',
    color: '#f97316',
    description:
      'MQTT 物联网消息传输协议，IoT 主流轻量级发布/订阅协议，QoS 三级保障，适用于低带宽、高延迟网络环境',
    address: '1883',
    kind: 'Broker',
    running: true
  },
  {
    key: 'http-restful',
    name: 'HTTP Restful',
    icon: 'ep:cloudy',
    color: '#dc2626',
    description:
      'HTTP Restful API，基于 HTTP/1.1 REST 接口，支持 GET/POST/PUT/DELETE 方法，JSON 数据格式，适用于 Web API 集成与测试',
    address: '18080',
    kind: 'Server',
    running: true
  }
])

/** 启动单个协议：当前只切换本页状态，后续接入协议服务时替换为接口调用 */
const startProtocol = (protocol: AgreementProtocol) => {
  protocol.running = true
}

/** 停止单个协议 */
const stopProtocol = (protocol: AgreementProtocol) => {
  protocol.running = false
}

/** 全部启动 */
const startAll = () => {
  protocols.value.forEach((protocol) => (protocol.running = true))
}

/** 全部停止 */
const stopAll = () => {
  protocols.value.forEach((protocol) => (protocol.running = false))
}

/** 高级配置、诊断、详情尚未接入，明确告知而不是留一个点了没反应的按钮 */
const openPending = (protocol: AgreementProtocol, action: string) => {
  ElMessage.info(`${protocol.name} 的${action}功能尚未接入`)
}
</script>

<style lang="scss" scoped>
.agreement-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.agreement-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.header-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  line-height: 28px;
  color: var(--el-text-color-primary);
}

.header-desc {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.header-actions {
  display: flex;
  flex: none;
  gap: 8px;
}

// 三列自适应：窄屏按卡片最小宽度自动降列，不出现横向滚动
.agreement-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 16px;
}

.protocol-card {
  height: 100%;
  border-radius: 8px;

  :deep(.el-card__body) {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 16px;
  }
}

.card-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.protocol-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  font-size: 18px;
  color: #fff;
}

.protocol-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  font-size: 12px;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.status.is-running {
  color: var(--el-color-success);
}

.status.is-stopped {
  color: var(--el-text-color-placeholder);
}

// 描述固定两行，卡片高度不一致时也保持底部操作区对齐
.protocol-desc {
  display: -webkit-box;
  min-height: 38px;
  margin: 10px 0 0;
  overflow: hidden;
  font-size: 12px;
  line-height: 19px;
  color: var(--el-text-color-secondary);
  -webkit-box-orient: vertical;
  line-clamp: 2;
  -webkit-line-clamp: 2;
}

.card-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.address {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.address-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.kind {
  padding: 0 6px;
  border-radius: 4px;
  font-size: 11px;
  line-height: 18px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.card-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;

  // 重置 Element 相邻按钮的默认外边距，间距统一交给 gap
  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}
</style>

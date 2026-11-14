<template>
  <div
    v-meta:id="'Fault-faultList-detail'"
    v-meta="{
      parent: '/Repair',
      parentName: '维修管理',
      name: '故障详情',
      hidden: true,
      disabled: true,
      button: false
    }"
    class="fault-detail-page"
  >
    <!-- 页面标题 -->
    <div class="page-header">
      <h2>故障详情</h2>
    </div>

    <!-- 故障详情卡片 -->
    <el-card class="detail-card" shadow="never">
      <template #header>
        <div class="card-header">
          <span class="header-title">
            <span class="header-bar"></span>
            故障详情
          </span>
        </div>
      </template>

      <div class="detail-body">
        <el-row :gutter="40">
          <!-- 左侧信息 -->
          <el-col :span="10">
            <div class="info-block">
              <div class="info-item">
                <span class="info-label">故障上报编码：</span>
                <span class="info-value">DINGSHUO_SB</span>
              </div>
              <div class="info-item">
                <span class="info-label">设备名称：</span>
                <span class="info-value">包装机</span>
              </div>
              <div class="info-item">
                <span class="info-label">设备类型：</span>
                <span class="info-value">包装机</span>
              </div>
              <div class="info-item">
                <span class="info-label">设备位置：</span>
                <span class="info-value">一号厂三号线</span>
              </div>
              <div class="info-item">
                <span class="info-label">故障上报时间：</span>
                <span class="info-value">2026-06-14 08:18:33</span>
              </div>
              <div class="info-item image-item">
                <span class="info-label">设备图片：</span>
                <div class="image-placeholder"></div>
              </div>
            </div>
          </el-col>

          <!-- 右侧信息 -->
          <el-col :span="14">
            <div class="info-block">
              <div class="info-item">
                <span class="info-label">上报人：</span>
                <span class="info-value">钱丽敏</span>
              </div>
              <div class="info-item">
                <span class="info-label">上报人联系方式：</span>
                <span class="info-value">15893986494</span>
              </div>
              <div class="info-item desc-item">
                <span class="info-label">故障描述：</span>
                <span class="info-value desc-text">
                  设备开机后运行约5分钟突然停机，控制面板报错"电机过载"，机身右侧有明显异响，出料口无法正常出料，重新启动后依旧无法正常运行，已停止使用。
                </span>
              </div>
            </div>
          </el-col>
        </el-row>
      </div>
    </el-card>
  </div>
</template>

<script setup>
// 纯展示页面，数据可按需改为 props 或接口请求
</script>

<style scoped>
.fault-detail-page {
  padding: 20px;
  background-color: #f5f7fa;
  min-height: 100vh;
}

.page-header {
  margin-bottom: 20px;
}

.page-header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: #303133;
}

.detail-card {
  border-radius: 4px;
}

.card-header {
  display: flex;
  align-items: center;
}

.header-title {
  display: flex;
  align-items: center;
  font-size: 16px;
  font-weight: 600;
  color: #303133;
}

.header-bar {
  display: inline-block;
  width: 4px;
  height: 16px;
  background-color: #409eff;
  border-radius: 2px;
  margin-right: 8px;
}

/* 详情信息 */
.detail-body {
  padding: 8px 0;
}

.info-block {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.info-item {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  line-height: 1.6;
}

.info-label {
  color: #909399;
  font-size: 13px;
  white-space: nowrap;
  flex-shrink: 0;
}

.info-value {
  color: #303133;
  font-size: 13px;
  word-break: break-all;
}

.desc-item {
  align-items: flex-start;
}

.desc-text {
  color: #606266;
  line-height: 1.8;
  flex: 1;
}

.image-item {
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.image-placeholder {
  width: 120px;
  height: 120px;
  background-color: #f2f3f5;
  border-radius: 4px;
  border: 1px dashed #dcdfe6;
}

/* Element Plus 样式覆盖 */
:deep(.el-card__header) {
  padding: 14px 20px;
  border-bottom: 1px solid #ebeef5;
}

:deep(.el-card__body) {
  padding: 20px;
}
</style>
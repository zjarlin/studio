<template>
  <!-- 维修详情卡片 -->
  <el-card class="detail-card" shadow="never">
    <template #header>
      <div class="card-header">
        <span class="header-title">
          <span class="header-bar"></span>
          维修详情
        </span>
      </div>
    </template>

    <div class="detail-body">
      <el-row :gutter="40">
        <!-- 左侧信息 -->
        <el-col :span="8">
          <div class="info-block">
            <div class="info-item">
              <span class="info-label">工单编号：</span>
              <span class="info-value">DINGSHUO_SB</span>
            </div>
            <div class="info-item">
              <span class="info-label">设备名称：</span>
              <span class="info-value">包装机</span>
            </div>
            <div class="info-item">
              <span class="info-label">设备位置：</span>
              <span class="info-value">一号厂三号线</span>
            </div>
            <div class="info-item">
              <span class="info-label">故障类型：</span>
              <span class="info-value">电气故障</span>
            </div>
            <div class="info-item">
              <span class="info-label">创建时间：</span>
              <span class="info-value">2026-06-14 08:18:33</span>
            </div>
            <div class="info-item image-item">
              <span class="info-label">维修完成图片：</span>
              <div class="image-placeholder"></div>
            </div>
          </div>
        </el-col>

        <!-- 中间信息 -->
        <el-col :span="8">
          <div class="info-block">
            <div class="info-item">
              <span class="info-label">故障描述：</span>
              <span class="info-value desc-text">
                设备开机后运行约5分钟突然停机，控制面板报错"电机过载"，机身右侧有明显异响，出料口无法正常出料，重新启动后依旧无法正常运行，已停止使用。
              </span>
            </div>
            <div class="info-item">
              <span class="info-label">维修预计完成时间：</span>
              <span class="info-value">2026-06-11 22:18:06</span>
            </div>
            <div class="info-item">
              <span class="info-label">当前维修人：</span>
              <span class="info-value">冯修岚</span>
            </div>
            <div class="info-item">
              <span class="info-label">当前维修人联系方式：</span>
              <span class="info-value">17786199561</span>
            </div>
          </div>
        </el-col>

        <!-- 右侧信息 -->
        <el-col :span="8">
          <div class="info-block">
            <div class="info-item">
              <span class="info-label">维修实际完成时间：</span>
              <span class="info-value">2026-06-09 13:51:47</span>
            </div>
            <div class="info-item">
              <span class="info-label">维修状态：</span>
              <el-tag type="primary" effect="light" class="status-tag">已完成</el-tag>
            </div>
            <div class="info-item">
              <span class="info-label">维修方案：</span>
              <ol class="solution-list">
                <li>断电检查线路，重新紧固接头</li>
                <li>更换磨损传动皮带</li>
                <li>空载测试→负载测试→恢复正常</li>
              </ol>
            </div>
          </div>
        </el-col>
      </el-row>
    </div>
  </el-card>
</template>

<script setup lang="ts">
// 纯展示：当前为静态示例数据，后续接入接口时改为 props。
</script>

<style scoped>
.detail-card,
.history-card {
  margin-bottom: 16px;
  border-radius: 4px;
}
.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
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
.desc-text {
  color: #606266;
  line-height: 1.8;
}
.status-tag {
  border-radius: 4px;
  padding: 0 12px;
  height: 28px;
  line-height: 28px;
}
.solution-list {
  margin: 0;
  padding-left: 18px;
  color: #303133;
  font-size: 13px;
  line-height: 1.8;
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
:deep(.el-card__header) {
  padding: 14px 20px;
  border-bottom: 1px solid #ebeef5;
}
:deep(.el-card__body) {
  padding: 20px;
}
</style>

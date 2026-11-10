<template>
  <div
    v-meta:id="'Alarm-alarmForm'"
    v-meta="{ page: true, name: '报警表单', path: '/Alarm/alarmForm', parent: '/Alarm', group: '报警管理' }" class="top">
    <span>
      报警类型：
      <span class="top-btn">全选</span>
      <span class="top-btn">电价异常</span>
      <span class="top-btn">集群故障报警</span>
      <span class="top-btn">用能报警</span>
      <span class="top-btn">过压</span>
      <span class="top-btn">过载</span>
      <span class="top-btn">欠压</span>
      <span class="top-btn">过流</span>
      <span class="top-btn">金额报警</span>
      <span class="top-btn">过温</span>
      <span class="top-btn">故障</span>
      <span class="top-btn">烟感</span>
      <span class="top-btn">电弧</span>
      <span class="top-btn">短路</span>
      <span class="top-btn">漏电</span>
      <span class="top-btn">断电</span>
      <span class="top-btn">低温</span>
      <span class="top-btn">通用</span>
      <span class="top-btn">离线</span>
      <span class="top-btn">其他</span>
      <span class="top-btn">变比报警</span>
      <span class="top-btn">抄表报警</span>
      <span class="top-btn">偏流报警</span>
      <span class="top-btn">联动规则报警</span>
    </span>
    <span>
      报警等级：
      <span class="top-btn">全选</span>
      <span class="top-btn">一般</span>
      <span class="top-btn">紧急</span>
      <span class="top-btn">严重</span>
    </span>
    <span>
      工单状态：
      <span class="top-btn">全选</span>
      <span class="top-btn">未派发</span>
      <span class="top-btn">未处理</span>
      <span class="top-btn">已处理</span>
    </span>
  </div>

  <div>
    <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px" label-width="68px">
      <el-form-item label="产品名称" prop="name">
        <el-input v-model="queryParams.name" class="!w-240px" clearable placeholder="请输入名称" />
      </el-form-item>
      <el-form-item label="状态" prop="status">
        <el-select v-model="queryParams.status" class="!w-240px" clearable placeholder="请选择状态">
          <el-option label="Zone one" value="shanghai" />
          <el-option label="Zone two" value="beijing" />
        </el-select>
      </el-form-item>
      <el-form-item label="创建时间" prop="createTime">
        <el-date-picker v-model="queryParams.createTime"
          :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]" class="!w-240px" end-placeholder="结束日期"
          start-placeholder="开始日期" type="daterange" value-format="YYYY-MM-DD HH:mm:ss" />
      </el-form-item>
      <el-form-item>
        <el-button v-hasPermi="['iot:product-category:query']">
          <Icon class="mr-5px" icon="ep:search" />
          搜索
        </el-button>
        <el-button>
          <Icon class="mr-5px" icon="ep:refresh" />
          重置
        </el-button>
        <el-button v-hasPermi="['iot:product-category:create']" plain type="primary">
          <Icon class="mr-5px" icon="ep:plus" />
          新增
        </el-button>
        <el-button v-hasPermi="['iot:product-category:export']" :loading="exportLoading" plain type="success">
          <Icon class="mr-5px" icon="ep:download" />
          导出
        </el-button>
        <el-button v-hasPermi="['iot:product-category:delete']" plain type="danger">
          <Icon class="mr-5px" icon="ep:delete" />
          批量删除
        </el-button>
      </el-form-item>
    </el-form>
  </div>

  <div class="main">
    <div class="item">
      <div class="item-top">
        <div class="item-top-left">
          <div>微电网研究院</div>
          <div>2025-07-23 17:03:55</div>
          <div>未派发</div>
        </div>
        <div class="item-top-right">
          <div>回顾</div>
          <div>详情</div>
        </div>
      </div>
      <div class="item-main">
        <div class="item-main-icon">
          <el-icon style="color:white;font-size: 20px;margin-top:8px;">
            <WarnTriangleFilled />
          </el-icon>
          <div style="margin-top:-5px;">通用</div>
        </div>
        <div class="item-main-content">
          <div>
            <span class="item-detail">
              <el-icon>
                <WarnTriangleFilled />
              </el-icon>
              网关识别号：25071805400002</span>
            <span class="item-detail">
              <el-icon>
                <WarnTriangleFilled />
              </el-icon>
              设备型号：ARCM300-Z-4G</span>
            <span class="item-detail">
              <el-icon>
                <WarnTriangleFilled />
              </el-icon>
              仪表地址：1</span>
            <span class="item-detail">
              <el-icon>
                <WarnTriangleFilled />
              </el-icon>
              回路名称：</span>
          </div>
          <div>
            <span class="item-detail">详情描述：</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive } from 'vue'
import { WarnTriangleFilled } from '@element-plus/icons-vue'

const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  name: '',
  status: '',
  createTime: ''
})
const queryFormRef = ref() // 搜索的表单
const exportLoading = ref(false) // 导出的加载中
</script>

<style scoped>
.top {
  width: 100%;
  height: calc(1000px - (100vw - 300px) * (600 / 900));
  min-height: 90px;
  max-height: 120px;
  padding: 10px;
}

.top-btn {
  line-height: 32px;
  border: 1px solid #67cecb;
  margin: 0 5px;
  padding-left: 10px;
  padding-right: 10px;
  cursor: pointer;
  background: rgb(1, 173, 168);
  color: white;
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
}

.main {
  margin-top: 10px;
  width: 100%;
  height: 620px;
}

.item {
  border: 1px solid #ccc;
}

.item-top {
  height: 40px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-left: 15px;
  padding-right: 35px;
}

.item-top-left {
  width: 350px;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
}

.item-top-right {
  width: 100px;
  display: flex;
  flex-direction: row;
  justify-content: space-around;
}

.item-main {
  width: 100%;
  height: 65px;
  display: flex;
}

.item-main-icon {
  width: 60px;
  height: 48px;
  background-color: #13ce66;
  margin-left: 15px;
  color: white;
  font-size: 12px;
  text-align: center;
}

.item-detail{
  margin:0 15px;
  text-align: center;
  font-size: 14px;
  font-weight: 400;
}
</style>
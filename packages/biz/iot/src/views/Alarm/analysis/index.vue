<template>
  <div
    v-meta:id="'Alarm-analysis'"
    v-meta="{ page: true, name: '报警分析', path: '/Alarm/analysis', parent: '/Alarm', group: '报警管理' }" class="up">
    <div class="left">
      <div class="left-top">
        <div class="left-top-box">
          <div>
            <div><span style="font-size: 30px;">230</span>个</div>
            <div>严重</div>
          </div>
          <div>
            <div>未派发</div>
            <div>未处理</div>
            <div>已处理</div>
          </div>
        </div>
        <div class="left-top-box">
          <div>
            <div><span style="font-size: 30px;">129</span>个</div>
            <div>紧急</div>
          </div>
          <div>
            <div>未派发</div>
            <div>未处理</div>
            <div>已处理</div>
          </div>
        </div>
        <div class="left-top-box">
          <div>
            <div><span style="font-size: 30px;">492</span>个</div>
            <div>一般</div>
          </div>
          <div>
            <div>未派发</div>
            <div>未处理</div>
            <div>已处理</div>
          </div>
        </div>
      </div>
      <div class="left-bottom">
        <div class="left-bottom-title">
          <div>今日报警信息</div>
          <div>报警数量：0</div>
        </div>
        <div class="left-bottom-table">
          <el-table :data="tableData" border style="width: 100%">
            <el-table-column prop="date" label="项目名称" />
            <el-table-column prop="name" label="描述" />
            <el-table-column prop="address" label="状态" />
            <el-table-column prop="address" label="时间" />
          </el-table>
        </div>
      </div>
    </div>
    <div class="right">
      <div class="right-top">
        <div class="right-top-title">报警设备排名</div>
        <div class="right-top-box">
          <span class="right-btn">本周</span>
          <span class="right-btn">本月</span>
          <span class="right-btn">本年</span>
        </div>
      </div>
      <div class="right-bottom">
        <div>
          <div style="width:100%;display: flex;justify-content: space-between;padding: 0 40px;">
            <div style="width:200px;display: flex;justify-content: space-between;">
              <div class="number-box">1</div>
              <div>
                <div>2#光伏逆变器DC2</div>
                <div>微电网研究院</div>
              </div>
            </div>
            <div style="width:360px;">
              <div style="right:0;">70</div>
              <el-progress :stroke-width="16" :percentage="70" />
            </div>
          </div>
          <el-divider style="margin:10px 0;" />
        </div>
        <div>
          <div style="width:100%;display: flex;justify-content: space-between;padding: 0 40px;">
            <div style="width:200px;display: flex;justify-content: space-between;">
              <div class="number-box">1</div>
              <div>
                <div>2#光伏逆变器DC2</div>
                <div>微电网研究院</div>
              </div>
            </div>
            <div style="width:360px;">
              <div style="right:0;">70</div>
              <el-progress :stroke-width="16" :percentage="70" />
            </div>
          </div>
          <el-divider style="margin:10px 0;" />
        </div>
      </div>
    </div>
  </div>

  <div class="bottom">
    <div class="bottom-title">
      <div class="right-top-title">报警设备排名</div>
      <div class="right-top-box">
        <span class="right-btn">本周</span>
        <span class="right-btn">本月</span>
        <span class="right-btn">本年</span>
      </div>
    </div>
    <div class="bottom-table" ref="chartDomOne">

    </div>
  </div>

</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import * as echarts from 'echarts';

let chartDomOne: any = ref(null);
let myChartOne: any = null;

// 初始化图表
let initChartOne = () => {
  myChartOne = echarts.init(chartDomOne.value);
  let option = {
    xAxis: {
      type: 'category',
      data: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    },
    yAxis: {
      type: 'value'
    },
    series: [
      {
        data: [120, 200, 150, 80, 70, 110, 130],
        type: 'bar',
        barWidth: 40,
        itemStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: '#83bff6' },
            { offset: 0.5, color: '#188df0' },
            { offset: 1, color: '#188df0' }
          ])
        },
      }
    ]
  };
  myChartOne.setOption(option);
}

onMounted(() => {
  initChartOne();
})

</script>

<style scoped>
.up {
  width: 100%;
  height: 445px;
  display: flex;
  justify-content: space-between;
}

.left {
  width: 60%;
  height: 445px;
  background: blue;
}

.left-top {
  width: 100%;
  height: 135px;
  background: red;
  display: flex;
  justify-content: space-between;
}

.left-top-box {
  width: 33%;
  min-width: 275px;
  height: 135px;
  background: green;
  display: flex;
  flex-direction: row;
  justify-content: space-around;
  align-items: center;
  text-align: center;
  color: white;
  border-radius: 8px;
}

.left-bottom {
  width: 100%;
  height: 300px;
  margin-top: 10px;
  background: yellow;
}

.left-bottom-title {
  padding: 0 10px;
  height: 38px;
  text-align: center;
  line-height: 38px;
  display: flex;
  justify-content: space-between;
}

.left-bottom-table {
  padding: 0 10px;
}

.right {
  width: 39%;
  height: 445px;
  background: pink;
}

.right-top {
  height: 38px;
  padding: 0 10px;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  text-align: center;
  line-height: 38px;
  align-items: center;
}

.right-top-box {
  width: 180px;
  display: flex;
  justify-content: space-between;
  line-height: 24px;
}

.right-btn {
  padding: 0 5px;
  border: 2px solid #01ada8;
  cursor: pointer;
  background: #99dedc;
  color: #01ada8;
}

.right-bottom {
  margin-top: 15px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.number-box {
  width: 50px;
  height: 50px;
  background-color: #f6f6f6;
  border-radius: 8px 8px 8px 8px;
  color: #01ada8;
  text-align: center;
  line-height: 50px;
}

.bottom {
  width: 100%;
  height: 300px;
  margin-top: 10px;
  background: yellow;
}

.bottom-title {
  display: flex;
  justify-content: space-between;
  padding: 10px 10px 0 10px;
}

.bottom-table {
  width: 100%;
  height: 260px;
}
</style>
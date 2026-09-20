<template>
  <div class='index' :class="open == true ? 'indexOpen' : ''">
    <div class="header">
      <div class="header_aside">

      </div>
      <div class="header_center" style="position: relative;">
        <span @click="fullScreen" style="cursor: pointer;">电力可视化大屏</span>
        <div class="header_act" style="position: absolute;bottom: 0;left: 50%;transform: translateX(-50%);">
        </div>
      </div>
      <div class="header_aside">

      </div>
    </div>
    <main class="main">
      <div class="main_aside">
        <div class="main_aside_item">
          <div class="main_aside_item_title">
            <span>当前在线</span>
          </div>
          <div class="main_aside_item_content">
            <div class="main_aside_item_icon"></div>
            <div class="main_aside_item_right">
              <div style="width: 100%;">
                <div>
                  <p style="font-size: 20px;">{{ StatusCount.state1 }}</p>
                </div>
                <div><span>当前在线</span></div>
              </div>
              <div class="main_aside_item_right_bottom">
                <div class="main_aside_item_text">
                  <span style="font-size: 12px;">设备总数</span><span>&ensp;{{ StatusCount.total }}</span>
                </div>
                <div class="main_aside_item_text">
                  <span style="font-size: 12px;">离线数</span><span>&ensp;
                    {{ StatusCount.state2 }}
                  </span>
                </div>
                <div class="main_aside_item_text">
                  <span style="font-size: 12px;">未激活数</span><span>&ensp;{{ StatusCount.state0 }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="main_aside_item">
          <div class="main_aside_item_title">
            <span>今日设备消息量</span>
          </div>
          <div class="main_aside_item_content">
            <div class="main_aside_item_icon"></div>
            <div class="main_aside_item_right">
              <div style="width: 100%;">
                <div>
                  <p style="font-size: 20px;">{{ MsgCount.dayCount }}</p>
                </div>
                <div><span>今日设备消息量</span></div>
              </div>
              <div class="main_aside_item_right_bottom">
                <div class="main_aside_item_text">
                  <span style="font-size: 12px;">当月设备消息量</span><span>&ensp;{{ MsgCount.monthCount }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="main_aside_item">
          <div class="main_aside_item_title">
            <span>累计创建设备数</span>
          </div>
          <div class="main_aside_item_content">
            <div class="main_aside_item_icon"></div>
            <div class="main_aside_item_right">
              <div style="width: 100%;">
                <div>
                  <p style="font-size: 20px;">{{ CreateCount.createCount }}</p>
                </div>
                <div><span>累计创建设备数</span></div>
              </div>
              <div class="main_aside_item_right_bottom">
                <div class="main_aside_item_text">
                  <span style="font-size: 12px;">设备总数</span><span>&ensp;{{ CreateCount.totalCount }}</span>
                </div>
                <div class="main_aside_item_text">
                  <span style="font-size: 12px;">删除数</span><span>&ensp;{{ CreateCount.deletedCount }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="main_aside_item">
          <div class="main_aside_item_title">
            <span>累计活跃设备数</span>
          </div>
          <div class="main_aside_item_content">
            <div class="main_aside_item_icon"></div>
            <div class="main_aside_item_right">
              <div style="width: 100%;">
                <div>
                  <p style="font-size: 20px;">5</p>
                </div>
                <div><span>累计活跃设备数</span></div>
              </div>
              <div class="main_aside_item_right_bottom">
                <div class="main_aside_item_text">
                  <span style="font-size: 12px;">上周周期</span><span style="color: #00FF00;">&ensp;+8%</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="main_content">
        <div class="main_content_item">
          <div class="main_content_item_title">
            <span>设备消息</span>
          </div>
          <div class="lefChart" ref="lefChart"></div>
        </div>
        <!-- <div style="width: 25px;"></div> -->
        <div class="main_content_item">
          <div class="main_content_item_title">
            <span>告警消息</span>
          </div>
          <div class="rigChart" ref="rigChart"></div>
        </div>

      </div>
      <div class="main_footer">
        <div class="main_footer_title">
          <span>设备在线趋势</span>
        </div>
        <div class="main_footer_content">
          <div class="lefooterChartfChart" ref="footerChart"></div>
        </div>
      </div>
    </main>
  </div>
</template>

<script setup lang='ts'>
import { getHomeAlarmTrend, getHomeCreateCount, getHomeMsgCount, getHomeMsgTrend, getHomeStatusCount } from '@/api/monitoring';
import * as echarts from 'echarts';
import { ref, onMounted, } from 'vue';


const open = ref(false)
const fullScreen = () => {
  open.value = !open.value
  mylefChart.resize(); // 写入密码妈咪妈咪哄 重置图表
}

defineExpose({ fullScreen })


const StatusCount: any = ref({})

const MsgCount = ref({
  dayCount: 0,
  monthCount: 0,
})

const CreateCount = ref({
  createCount: 0,
  deletedCount: 0,
  totalCount: 0
})

const headerApi = async () => {
  const data = await getHomeStatusCount({}) //各状态统计列表

  StatusCount.value = data

  const data3 = await getHomeMsgCount({}) // 设备消息数量统计
  MsgCount.value.dayCount = data3.dayCount
  MsgCount.value.monthCount = data3.monthCount

  const { createCount, deletedCount, totalCount } = await getHomeCreateCount({}) // 设备创建数量统计
  CreateCount.value.createCount = createCount
  CreateCount.value.deletedCount = deletedCount
  CreateCount.value.totalCount = totalCount

}




const MsgTrend: any = ref({
  down: {},
  up: {}
})
const lefChart = ref(null);
let mylefChart: any = null;

const lefChartFn = () => {
  mylefChart = echarts.init(lefChart.value);
  mylefChart.setOption({
    title: {
      text: '单位/个',
      textStyle: {
        color: '#B4C0CC',
        fontSize: 12
      },
    },
    tooltip: {
      trigger: 'item',
      axisPointer: { // 坐标轴指示器，坐标轴触发有效
        type: 'line' // 默认为直线，可选为：'line' | 'shadow'
      },
    },
    grid: {
      left: '2%',
      right: '4%',
      bottom: '10%',
      top: '20%',
      containLabel: true
    },
    legend: {
      data: ['上行消息数', '下行消息数'],
      right: '10%',
      top: '5%',
      textStyle: {
        color: "#fff"
      },
      itemWidth: 15,
      itemHeight: 10,
      itemGap: 25,
    },
    xAxis: {
      type: 'category',
      data: MsgTrend.value.up.key,
      axisLine: {
        lineStyle: {
          color: '#cdd5e2'
        },
      },
      axisLabel: {
        textStyle: {
          color: "#B4C0CC"
        },
      },
    },
    yAxis: [{
      type: 'value',
      axisLine: {
        show: false,
        lineStyle: {
          color: '#cdd5e2'
        },
      },
      splitLine: {
        show: false,
      },
      axisLabel: {
        textStyle: {
          color: "#B4C0CC"
        },
      },
    },
    {
      type: "value",
      name: "",
      nameTextStyle: {
        color: "#666666"
      },
      position: "right",
      axisLine: {
        lineStyle: {
          color: '#cdd5e2',
        }
      },
      splitLine: {
        show: false,
      },
      axisLabel: {
        show: false,
        formatter: "{value} %", //右侧Y轴文字显示
        textStyle: {
          color: "#666666"
        }
      }
    }
    ],
    series: [{
      name: '上行消息数',
      type: 'bar',
      barWidth: '12px',
      // showBackground: true,
      itemStyle: {
        normal: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{
            offset: 0,
            color: '#00BFFF'
          }, {
            offset: 0.1,
            color: '#4169E133'
          }, {
            offset: 0.9,
            color: '#4169E1'
          }, {
            offset: 1,
            color: '#4169E1'
          }]),
          barBorderRadius: 0,
        },
      },
      data: MsgTrend.value.up.value
    }, {
      name: "下行消息数",
      type: "line",
      yAxisIndex: 1, //使用的 y 轴的 index，在单个图表实例中存在多个 y轴的时候有用
      smooth: false, //平滑曲线显示

      symbol: "circle", //标记的图形为实心圆
      symbolSize: 8, //标记的大小
      itemStyle: {
        normal: {
          color: '#ffa43a',
          borderColor: 'rgba(255, 234, 0, 0.5)',  //圆点透明 边框
          borderWidth: 5
        },
      },
      lineStyle: {
        color: "#ffa43a",
      },
      data: MsgTrend.value.down.value
    }
    ]
  })
};
const lefChartApi = async () => {
  const data2 = await getHomeMsgTrend({}) // 设备消息趋势
  MsgTrend.value.up.key = Object.keys(data2.up)
  MsgTrend.value.up.value = Object.values(data2.up)
  MsgTrend.value.down.key = Object.keys(data2.down)
  MsgTrend.value.down.value = Object.values(data2.down)

  if (data2) {
    lefChartFn()
  }
  /* mylefChart.setOption(
    {
      series: [{
        data: MsgTrend.value.up.value
      }, {
        data: MsgTrend.value.down.value
      }]
    }
  ) */

}



const AlarmTrend: any = ref({
  alarm: {},
  msg: {}
})
const rigChart = ref(null);
const rigChartFn = () => {
  const myChart = echarts.init(rigChart.value);
  myChart.setOption({
    title: {
      text: '单位/个',
      textStyle: {
        color: '#B4C0CC',
        fontSize: 12,
      }
    },
    tooltip: {
      trigger: 'item',
      axisPointer: { // 坐标轴指示器，坐标轴触发有效
        type: 'line' // 默认为直线，可选为：'line' | 'shadow'
      }
    },
    grid: {
      left: '2%',
      right: '4%',
      bottom: '10%',
      top: '20%',
      containLabel: true
    },
    legend: {
      data: ['消息数', '告警数'],
      right: '10%',
      top: '5%',
      textStyle: {
        color: "#fff"
      },
      itemWidth: 15,
      itemHeight: 10,
      itemGap: 25
    },
    xAxis: {
      type: 'category',
      // data: ['06/01', '06/02', '06/03', '06/04', '06/05', '06/06', '06/07', '06/08', '06/09', '06/10'],
      data: AlarmTrend.value.alarm.key,
      axisLine: {
        lineStyle: {
          color: '#cdd5e2'
        }
      },
      axisLabel: {
        textStyle: {
          color: "#B4C0CC"
        }
      },
    },
    yAxis: [{
      type: 'value',
      axisLine: {
        show: false,
        lineStyle: {
          color: '#cdd5e2'
        }
      },
      splitLine: {
        show: false,
      },
      axisLabel: {
        textStyle: {
          color: "#B4C0CC"
        }
      },
    },
    {
      type: "value",
      name: "",
      nameTextStyle: {
        color: "#666666"
      },
      position: "right",
      axisLine: {
        lineStyle: {
          color: '#cdd5e2'
        }
      },
      splitLine: {
        show: false,
      },
      axisLabel: {
        show: false,
        formatter: "{value} %", //右侧Y轴文字显示
        textStyle: {
          color: "#666666"
        }
      }
    }
    ],
    series: [{
      name: '消息数',
      type: 'bar',
      barWidth: '12px',
      itemStyle: {
        normal: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{
            offset: 0,
            color: '#00BFFF'
          }, {
            offset: 0.1,
            color: '#4a4a4a33'
          }, {
            offset: 0.9,
            color: '#29acff'
          }, {
            offset: 1,
            color: '#4bdfff'
          }]),
          barBorderRadius: 0,
        },
      },
      // data: [400, 400, 300, 300, 300, 400, 400, 400, 300, 250, 300]
      data: AlarmTrend.value.msg.value
    }, {
      name: "告警数",
      type: "line",
      yAxisIndex: 1, //使用的 y 轴的 index，在单个图表实例中存在多个 y轴的时候有用
      smooth: false, //平滑曲线显示

      symbol: "circle", //标记的图形为实心圆
      symbolSize: 8, //标记的大小
      itemStyle: {
        normal: {
          color: '#ffa43a',
          borderColor: 'rgba(255, 234, 0, 0.5)',  //圆点透明 边框
          borderWidth: 5
        },
      },
      lineStyle: {
        color: "#ffa43a"
      },
      // data: [4.2, 3.8, 4.8, 3.5, 2.9, 2.8, 3, 5, 4, 3.2]
      data: AlarmTrend.value.alarm.value
    }
    ]
  })
};
const rigChartApi = async () => {
  const data = await getHomeAlarmTrend({}) // 设备告警消息趋势
  AlarmTrend.value.alarm.key = Object.keys(data.alarm)
  AlarmTrend.value.alarm.value = Object.values(data.alarm)
  AlarmTrend.value.msg.key = Object.keys(data.msg)
  AlarmTrend.value.msg.value = Object.values(data.msg)

  if (data) {
    rigChartFn()
  }
}


const footerChart = ref(null);
let myfooterChart: any;

const footerChartFn = () => {
  myfooterChart = echarts.init(footerChart.value);
  myfooterChart.setOption({
    tooltip: {
      trigger: 'axis',
    },
    legend: {
      data: ['在线率', '离线率'],
      right: '5%',
      top: '5%',
      textStyle: {
        color: "#fff"
      },
      itemWidth: 15,
      itemHeight: 10,
      itemGap: 25
    },
    grid: {
      left: '3%',
      right: '4%',
      bottom: '3%',
      containLabel: true
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: ['07/01', '07/02', '07/03', '07/04', '07/05', '07/06', '07/07', '07/08', '07/09', '07/10'],
      axisLine: {
        lineStyle: {
          color: '#cdd5e2'
        }
      },
      axisLabel: {
        textStyle: {
          color: "#B4C0CC"
        }
      },
    },
    yAxis: {
      type: 'value',
      axisLine: {
        show: false,
        lineStyle: {
          color: '#cdd5e2'
        }
      },
      splitLine: {
        show: false,
      },
      axisLabel: {
        textStyle: {
          color: "#B4C0CC"
        }
      },
    },
    series: [
      {
        name: '在线率',
        type: 'line',
        data: [120, 132, 101, 134, 90, 230, 210, 250, 120, Math.round(Math.random() * 150) + 50]
      },
      {
        name: '离线率',
        type: 'line',
        data: [220, 182, 191, 234, 290, 330, 310, 111, 200, Math.round(Math.random() * 100) + 5],
        lineStyle: {
          normal: {
            width: 1,
            color: '#00FFFF',
          }
        },
      },
    ]
  })
}

const footerChartApi = () => {
  if (myfooterChart) {
    myfooterChart.setOption({
      series: [{
        data: [120, 132, 101, 134, 90, 230, 210, 250, 120, Math.round(Math.random() * 150) + 50]
      }, {
        data: [220, 255, 191, 234, 290, 330, 310, 111, 200, 50 + Math.round(Math.random() * 100)],
      }]
    })
  }

}


onMounted(() => {
  headerApi()

  lefChartApi()
  rigChartApi()

  footerChartApi()
  footerChartFn()
})


</script>

<style scoped>
.index {
  /* position: fixed;
  top: 0;
  left: 0;
  z-index: 9999;
  width: 100vw;
  height: 100vh; */
  width: 100%;
  height: 100%;
  color: #fff;
  background-image: url('@/assets/imgs/monitoring/homeBJ.png');
  background-size: 100% 100%;
  box-sizing: border-box;
}

.indexOpen {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 9999;
  width: 100vw;
  height: 100vh;
}

.header {
  width: 100%;
  height: 60px;
  text-align: center;
  display: flex;
  align-items: center;
  background-image: url('@/assets/imgs/monitoring/header.png');
  background-size: 100% 100%;
}

.header_aside {
  flex: 2;
  display: flex;
  align-items: center;
}

.header_center {
  flex: 8;
  font-weight: 600;
  font-size: 25px;
  letter-spacing: 5px;
}

.header_act {
  pointer-events: none;
  width: 250px;
  height: 100px;
  margin-bottom: -20px;
  background-image: url('@/assets/imgs/monitoring/allTopBottom.png');
  background-size: 100% 100%;
}

.main {
  width: 100%;
  padding: 20px;
  box-sizing: border-box;
}

.main_aside {
  width: 100%;
  text-align: center;
  /* display: flex;
  justify-content: space-between;
  align-items: center; */
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 20px;
  box-sizing: border-box;
}

.main_aside_item {
  /* width: 400px; */
  height: 205px;
  background-image: url('@/assets/imgs/monitoring/Group 1142813279.png');
  background-size: 100% 100%;
  box-sizing: border-box;
}


.main_aside_item .main_aside_item_title {
  width: 100%;
  text-align: left;
  height: 35px;
  font-weight: 600;
  line-height: 35px;
  text-indent: 20px;
}

.main_aside_item_content {
  width: 100%;
  padding: 40px;
  height: calc(100% - 35px);
  display: flex;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
}

.main_aside_item .main_aside_item_icon {
  width: 120px;
  height: 110px;
  margin-right: 10px;
  box-sizing: border-box;
}

.main_aside_item:nth-child(1) .main_aside_item_icon {
  background-image: url('@/assets/imgs/monitoring/Group 1142813306.png');
  background-size: 100% 100%;
}

.main_aside_item:nth-child(2) .main_aside_item_icon {
  background-image: url('@/assets/imgs/monitoring/Group 1142813303.png');
  background-size: 100% 100%;
}

.main_aside_item:nth-child(3) .main_aside_item_icon {
  background-image: url('@/assets/imgs/monitoring/Group 1142813267.png');
  background-size: 100% 100%;
}

.main_aside_item:nth-child(4) .main_aside_item_icon {
  background-image: url('@/assets/imgs/monitoring/Group 1142813307.png');
  background-size: 100% 100%;
}

.main_aside_item .main_aside_item_right {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.65);
  height: 100%;
  text-align: left;
  width: 100%;
  display: flex;
  align-content: space-between;
  justify-content: space-between;
  flex-wrap: wrap;
  box-sizing: border-box;
}

.main_aside_item_right p {
  color: #fff;
}

.main_aside_item_right_bottom {
  display: flex;
  justify-content: space-between;
  width: 100%;
}

.main_aside_item_text span:nth-child(2) {
  color: #fff;
}

.main_content {
  width: 100%;
  height: 250px;
  margin: 20px 0;
  /* display: flex;
  justify-content: space-between; */
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 20px;
  box-sizing: border-box;
}

.main_content_item {
  /* width: 100%; */
  height: 100%;
  background-image: url('@/assets/imgs/monitoring/Group 1142813308.png');
  background-size: 100% 100%;
  box-sizing: border-box;
}

.main_content_item_title {
  width: 100%;
  text-align: left;
  height: 30px;
  font-weight: 600;
  line-height: 30px;
  text-indent: 20px;
}

.lefChart {
  /* flex: 1; */
  width: 100%;
  padding: 20px 10px;
  height: calc(100% - 30px);
  box-sizing: border-box;
}

.rigChart {
  /* flex: 1; */
  padding: 20px 10px;
  height: calc(100% - 30px);
  box-sizing: border-box;
}

.main_footer {
  width: 100%;
  height: 300px;
  background-image: url('@/assets/imgs/monitoring/Group 1142813309.png');
  background-size: 100% 100%;
  box-sizing: border-box;
}

.main_footer_title {
  width: 100%;
  text-align: left;
  height: 30px;
  font-weight: 600;
  line-height: 30px;
  text-indent: 20px;
}

.main_footer_content {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
}

.lefooterChartfChart {
  padding: 10px 0;
  height: calc(100% - 30px);
  box-sizing: border-box;
}
</style>

<template>
  <div class="base Moclass" :class="open == true ? 'MoindexOpen' : ''">
    <ul class="infinite-list" style="overflow: auto">
      <div class="title">
        <div class="title-left">
          <div>{{ time }}</div>
          <div>{{ date }}</div>
          <div>{{ weekday }}</div>
          <div>⛅</div>
        </div>
        <div class="title-right">
          <div v-if="!$route.fullPath.includes('Com')" style="color:#8EC2FF;cursor: pointer;" @click="fullScreen">后台管理
          </div>
          <div class="right-icon">
            <img src="/UI/button1.png" alt="" style="cursor: pointer;">
            <img src="/UI/button2.png" alt="" style="cursor: pointer;">
            <img src="/UI/button3.png" alt="" style="cursor: pointer;">
            <img :src=userImg alt="" style="cursor: pointer;">
            <!-- <div class="icon-button" style="background:url(/UI/button1.png);"></div>
          <div class="icon-button" style="background:url(/UI/button2.png);"></div>
          <div class="icon-button" style="background:url(/UI/button3.png);"></div>
          <div class="icon-button" style="background:url(/UI/button4.png);"></div> -->
          </div>
        </div>
      </div>
      <div class="bodybody">
        <div class="body-top">
          <div class="top-left">
            <div class="table-one-title">
              <div style="color: rgba(232,253,250,0.85);margin-left:20px;">设备在线总数</div>
              <div style="font-size: 18px;color: #98D3FF;">{{ deviceOnline }}</div>
            </div>
            <div class="box-one-title">
              <div>设备状态</div>
              <div>所在客户组</div>
            </div>
            <div class="box-one-content">
              <div v-for="(item, index) in dataOne" :key="index"
                :class="{ 'box-one-item': Number(index) % 2 === 0, 'box-one-item2': Number(index) % 2 !== 0 }">
                <div style="width:200px;margin-left:-20px;">
                  <div style="font-size: 12px;color: rgba(255,255,255,0.65);display:block;">
                    设备名称：
                    <span style="font-size: 14px;color: rgba(255,255,255,0.85);">{{ item.name }}</span>
                  </div>
                  <div style="font-size: 12px;color: rgba(255,255,255,0.65);">
                    在线时长：
                    <span style="font-size: 14px;color: rgba(255,255,255,0.85);">{{ item.duration }}</span>
                  </div>
                </div>
                <div style="width:100px;display: flex;justify-content: center;align-items: center;">
                  <img :src=userImg width="32px" height="32px" alt="">
                  <div style="line-height: 62px;font-size: 14px;color: rgba(255,255,255,0.85);">{{ item.tenantName }}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div class="mid">
            <div class="background2"></div>
            <div class="background3"></div>
            <div class="dot-title" @click="isShowTip = true">{{ userName }}</div>
            <div class="dot-top"></div>
            <div class="dot-bottom"></div>
            <div class="tip" v-if="isShowTip">
              <div class="tip-close" @click="isShowTip = false"></div>
              <div class="tip-title">信息</div>
              <div
                style="margin-top:20px;margin-left:40px;display: flex;flex-direction: column;color:white;font-size: 20px;;">
                <div>用户信息：{{ userName }}</div>
                <div>设备数量：{{ deviceTotal }}</div>
              </div>
              <!-- <div class="tip-content">
              <div v-for="(item, index) in tipList" :key="index" class="tip-item">
                <div>{{ item.name }}</div>
                <div style="font-size: 12px;color: #7DCDFF;">在线设备</div>
                <div>{{ item.number }}</div>
                <img src="/public/UI/tip-go.png" alt="">
              </div>
            </div> -->
            </div>
          </div>
          <div class="top-right">
            <div class="right-one" ref="chartDomTwo"></div>
            <div class="right-two">
              <div class="table-two-title">
                <div style="color: rgba(232,253,250,0.85);margin-left:15px;">新增设备数量</div>
                <div style="font-size: 18px;color: #98D3FF;">{{ deviceUpdate }}</div>
              </div>
              <div class="right-two-box" ref="chartDomThree"></div>
            </div>
          </div>
        </div>
        <div class="body-bottom">
          <div class="bottom-left">
            <div class="left-one-box" ref="chartDomFour"></div>
            <div style="display:flex;margin-left:20px;">
              <div class="ball-box">
                <div class="ball" style="background: #FB607E;"></div>
                <div class="ball" style="background: #F9B976;"></div>
                <div class="ball" style="background: #16ACF8;"></div>
                <div class="ball" style="background: #08F1FC;"></div>
                <div class="ball" style="background: #5D7FFF;"></div>
              </div>
              <div class="bLeft-right-box">
                <div class="bLeft-right-content">
                  <div class="BLR-top">告警（个）</div>
                  <div class="BLR-top">占比</div>
                  <div class="BLR-bottom" style="color: #FB607E;" v-if="dataFour[3]">{{
                    dataFour[3].count }}</div>
                  <div class="BLR-bottom" style="color: #FB607E;" v-if="dataFour[3]">{{
                    dataFour[3].percent }}%</div>
                </div>
                <div class="bLeft-right-content">
                  <div class="BLR-top">离线（个）</div>
                  <div class="BLR-top">占比</div>
                  <div class="BLR-bottom" style="color: #F9B976;" v-if="dataFour[2]">{{
                    dataFour[2].count }}</div>
                  <div class="BLR-bottom" style="color: #F9B976;" v-if="dataFour[2]">{{
                    dataFour[2].percent }}%</div>
                </div>
                <div class="bLeft-right-content">
                  <div class="BLR-top">正常（个）</div>
                  <div class="BLR-top">占比</div>
                  <div class="BLR-bottom" style="color:#16ACF8;" v-if="dataFour[1]">{{
                    dataFour[1].count }}</div>
                  <div class="BLR-bottom" style="color:#16ACF8;" v-if="dataFour[1]">{{
                    dataFour[1].percent }}%</div>
                </div>
                <div class="bLeft-right-content">
                  <div class="BLR-top">未激活（个）</div>
                  <div class="BLR-top">占比</div>
                  <div class="BLR-bottom" style="color: #08F1FC;" v-if="dataFour[0]">{{
                    dataFour[0].count }}</div>
                  <div class="BLR-bottom" style="color: #08F1FC;" v-if="dataFour[0]">{{
                    dataFour[0].percent }}%</div>
                </div>
                <div class="bLeft-right-content">
                  <div class="BLR-top">故障（个）</div>
                  <div class="BLR-top">占比</div>
                  <div class="BLR-bottom" style="color: #5D7FFF;" v-if="dataFour[4]">{{
                    dataFour[4].count }}</div>
                  <div class="BLR-bottom" style="color:#5D7FFF;" v-if="dataFour[4]">{{
                    dataFour[4].percent }}%</div>
                </div>
              </div>
            </div>
          </div>
          <div class="bottom-mid">
            <div class="bottom-mid-box">
              <div class="bottom-mid-title">
                <div>项目名称</div>
                <div>设备名称</div>
                <div>详情描述</div>
                <div>报警等级</div>
                <div>异常发生时间</div>
              </div>
              <div class="bottom-mid-content">
                <div v-for="(item, index) in dataFive" :key="index"
                  :class="{ 'bottom-mid-item': Number(index) % 2 === 0, 'bottom-mid-item2': Number(index) % 2 !== 0 }">
                  <div style="width:60px;margin-left:25px;">{{ item.tenantName }}</div>
                  <div style="width:150px;margin-left:25px;">{{ item.deviceName }}</div>
                  <div style="width:150px;margin-left:10px;">{{ item.alarmContent }}</div>
                  <div style="width:80px;">{{ item.alarmLevelDesc }}</div>
                  <div style="width:120px;">{{ item.alarmTimeStr }}</div>
                </div>
              </div>
            </div>
          </div>

          <!-- <div class="bottom-mid">
          <div class="bottom-box">
            <table border="0" cellspacing="0" width="880px">
              <thead>
                <tr>
                  <th scope="col">项目名称</th>
                  <th scope="col">回路名称</th>
                  <th scope="col">详情描述</th>
                  <th scope="col">报警等级</th>
                  <th scope="col">事件类型</th>
                  <th scope="col">异常发生时间</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(item, index) in AlarmTableData" :key="index"
                  :class="{ 'box-two-item': index % 2 === 0, 'box-two-item2': index % 2 !== 0 }">
                  <td>{{ item.A }}</td>
                  <td>{{ item.B }}</td>
                  <td>{{ item.C }}</td>
                  <td>{{ item.D }}</td>
                  <td>{{ item.E }}</td>
                  <td>{{ item.F }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div> -->
          <div class="bottom-right">
            <div class="bottom-right-content">
              <div class="bottom-right-box">
                <img src="/UI/six-one.png" alt="">
                <div>
                  <div class="box-mid-top" v-if="dataSix">{{ dataSix.currentMonthCount }}</div>
                  <div class="box-mid-bottom">当月总数（个）</div>
                </div>
                <div>
                  <div class="box-mid-top" style="font-size: 20px;color: rgba(43,255,0,0.85);"
                    v-if="dataSix.monthQoq >= 0">
                    {{ dataSix.monthQoq }}%
                  </div>
                  <div class="box-mid-top" style="font-size: 20px;color: rgba(255,0,0,0.85);"
                    v-if="dataSix.monthQoq < 0">
                    {{ dataSix.monthQoq }}%
                  </div>
                  <div class="box-mid-bottom">环比</div>
                </div>
              </div>
              <div class="bottom-right-box">
                <img src="/UI/six-two.png" alt="">
                <div>
                  <div class="box-mid-top" v-if="dataSix">{{ dataSix.currentMonthHandleCount
                  }}</div>
                  <div class="box-mid-bottom">
                    当月已处理（个）
                  </div>
                </div>
                <div>
                  <div class="box-mid-top" style="font-size: 20px;color: rgba(255,0,0,0.85);"
                    v-if="dataSix.monthHandleQoq < 0">
                    {{ dataSix.monthHandleQoq }}%
                  </div>
                  <div class="box-mid-top" style="font-size: 20px;color: rgba(43,255,0,0.85);"
                    v-if="dataSix.monthHandleQoq >= 0">
                    {{ dataSix.monthHandleQoq }}%
                  </div>
                  <div class="box-mid-bottom">环比</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ul>
  </div>

</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import * as echarts from 'echarts';
import { mapGetStatusCount, mapGetOnlineData, mapGetAlarmCount, mapGetDeviceAddTrend, mapGetAlarmDetailList, mapGetDeviceTypeCount } from '../../api/bigScreen/map'


let userName: any = ref('');
let deviceTotal: any = ref(0);
let deviceOnline: any = ref(0);
let deviceUpdate: any = ref(0);
let userImg: any = ref('');

// 表二
let dataTwoOne: any = ref([]);
let dataTwoTwo: any = ref([]);
const getListTwo = async () => {
  try {
    let data: any;
    data = await mapGetDeviceTypeCount('');
    dataTwoOne.value = data.left;
    dataTwoTwo.value = data.right;

  } finally {
    initChartTwo();
  }
}
getListTwo()


//表五
let dataFive: any = ref([]);
const getListFive = async () => {
  try {
    let data: any;
    data = await mapGetAlarmDetailList('');
    dataFive.value = data.list;
    console.log(data.list);

  } finally {
  }
}

// 表三
let dataThreeOne: any = ref([]);
let dataThreeTwo: any = ref([]);
const getListThree = async () => {
  try {
    let data: any;
    data = await mapGetDeviceAddTrend('');
    dataThreeOne.value = data.xAxis;
    dataThreeTwo.value = data.yAxis;
    deviceUpdate.value = data.yAxis[data.yAxis.length - 1];
  } finally {
    initChartThree();
  }
}


// 表六
let dataSix: any = ref([]);
const getListSix = async () => {
  try {
    let data: any;
    data = await mapGetAlarmCount('');
    dataSix.value = data;
  } finally {

  }
}

// 表一
let dataOne: any = ref([]);
const getListOne = async () => {
  try {
    let data: any;
    data = await mapGetOnlineData('');
    dataOne.value = data.list;
    deviceTotal.value = data.total;
    deviceOnline.value = data.online;

    // userName.value = data.list[0].tenantName;
    userName.value = '默认项目';
    if (userName.value == '默认项目') {
      userImg.value = '/UI/buttonO.png';
    }
    else if (userName.value == '孟津一中') {
      userImg.value = '/UI/buttonM.png';
    }
  } finally {

  }
}


// 表四
let dataFour: any = ref([]);
let dataFourSum = 0;
const getListFour = async () => {
  try {
    let data: any;
    data = await mapGetStatusCount('');
    dataFour.value = data.list;
    dataFourSum = data.total;
  } finally {
    initChartFour();
  }
}

//日期时间
const date = ref('')
const time = ref('')
const weekday = ref('')

/* 统一格式化函数 */
function setNow() {
  const now = new Date()
  // 日期：2025年08月01日
  date.value = now.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).replace(/\//g, '-').replace('-', '-');
  // 时间：15:30:45
  time.value = now.toLocaleTimeString('zh-CN', {
    hour12: false
  })
  // 星期：星期五
  weekday.value = now.toLocaleDateString('zh-CN', {
    weekday: 'long'
  })
}

let isShowTip = ref(false);


let chartDomTwo: any = ref(null);
let myChartTwo: any = null;

// 初始化图表
let initChartTwo = () => {
  myChartTwo = echarts.init(chartDomTwo.value);
  let option = {
    tooltip: {
      show: false
    },
    legend: {
      show: false
    },
    grid: {
      bottom: 0,
      top: "20%",
      containLabel: true
    },
    //轴相关设置
    xAxis: {
      show: false,
      type: 'value',
      axisLine: {
        show: false,
        lineStyle: {
          color: "#ccc"
        }
      },
      axisTick: {
        alignWithLabel: false
      }
    },
    //Y轴相关设置
    yAxis: {
      type: 'category',
      data: dataTwoOne.value,
      splitLine: {
        show: false,
        lineStyle: {
          color: "#6c7b8a"
        }
      },
      axisLine: {
        show: false,
        lineStyle: {
          color: "#ccc"
        }
      },
      axisTick: {
        alignWithLabel: true
      },
      axisLabel: {
        interval: 0,
        show: true,
        // 更改x轴文字颜色的配置
        textStyle: {
          color: 'white'
        }
      }
    },
    series: [
      //这个是作为背景的柱子
      {
        name: '2011',
        type: 'bar',
        itemStyle: {
          normal: {
            barBorderRadius: [0, 5, 5, 0],
            color: "rgba(49,44,65,1)"
          }
        },
        data: [5, 5, 5, 5, 5, 5, 5],//数据取实际数据的最大值，这样设置出来的图形效果比较饱满
        barWidth: 5, //控制柱状图主子的宽度
        barGap: "-100%",
        animation: false,
      },
      //实际显示数据的柱子
      {
        name: '2012',
        type: 'bar',
        barWidth: 5, //控制柱状图主子的宽度
        itemStyle: {
          normal: {
            barBorderRadius: [0, 5, 5, 0],//设置圆角
            color: '#54A2F7'
          }
        },
        label: {
          formatter: function (data: any) {
            let result = "";
            result = data.value; //data.name是字段名
            return result;
          },
          show: "true",
          position: "right",
          color: "#FFF",
          fontSize: "14"
        },
        data: dataTwoTwo.value //实际数据
      }
    ]
  };

  myChartTwo.setOption(option);
}

let chartDomThree: any = ref(null);
let myChartThree: any = null;

// 初始化图表
let initChartThree = () => {
  myChartThree = echarts.init(chartDomThree.value);
  let option = {
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: dataThreeOne.value,
      axisLabel: {
        textStyle: {
          color: 'white'
        }
      }
    },
    yAxis: {
      type: 'value',
      splitLine: {
        lineStyle: {
          color: 'rgba(255,255,255,0.3)'
        }
      },
      axisLabel: {
        textStyle: {
          color: 'white'
        }
      }
    },
    series: [
      {
        data: dataThreeTwo.value,
        type: 'line',
        smooth: true,
        itemStyle: {
          normal: {
            color: 'rgb(7, 131, 250)',//折线点的颜色
          }
        },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: '#0783FA55' },
              { offset: 1, color: 'rgba(84, 112, 198, 0.05)' }
            ]
          }
        }
      }
    ]
  };
  myChartThree.setOption(option);
}

let chartDomFour: any = ref(null);
let myChartFour: any = null;

// 初始化图表
let initChartFour = () => {
  let data: any = ref([]);
  let dataItem: any = {
    value: '',
    name: ''
  }
  for (let i = 0; i < dataFour.value.length; i++) {
    dataItem.value = dataFour.value[i].count;
    dataItem.name = dataFour.value[i].name;
    data.value.push(dataItem);
    dataItem = {
      value: '',
      name: ''
    }
  }
  myChartFour = echarts.init(chartDomFour.value);
  let option = {
    title: {
      text: '{a|' + dataFourSum + '}' + '\n' + '{b| 设备总数}',
      y: '50%',
      x: '51%',
      textAlign: 'center',
      textVerticalAlign: 'middle',
      textStyle: {
        rich: {
          a: {
            color: '#59AFFF',
            fontSize: 40,
          },
          b: {
            color: '#fff',
            fontSize: 14,
            align: 'center'
          }
        }
      },
    },
    tooltip: {
      trigger: 'item'
    },
    series: [
      {
        name: '设备数量',
        type: 'pie',
        radius: ['65%', '80%'],
        center: ['55%', '50%'],
        avoidLabelOverlap: false,
        itemStyle: {
          borderRadius: 10,
          normal: {
            color: function (colors: any) {
              var colorList = [
                '#08F1FC',
                '#16ACF8',
                '#F9B976',
                '#FB607E',
                '#5D7FFF',
              ];
              return colorList[colors.dataIndex];
            }
          },
        },
        label: {
          color: ' #fff',
          show: false,
          formatter: '{d}%\n{b}',
          position: 'center',
        },
        labelLine: {
          show: false
        },
        data: data.value,
      }
    ]
  };
  myChartFour.setOption(option);
}


onMounted(() => {
  initChartTwo();
  // initChartThree();
  // initChartFour();
  getListOne();
  getListThree();
  getListFour();
  getListFive();
  getListSix();

  setNow();
  let timer: any;
  timer = setInterval(setNow, 1000);
})



const open = ref(false)
const fullScreen = () => {
  open.value = !open.value
  //   mylefChart.resize();
}

defineExpose({
  fullScreen
})
</script>

<style scoped>
.infinite-list {
  width: 100vw;
  height: 100vh;
  padding: 0;
  margin: 0;
  list-style: none;
  /* 隐藏滚动条 */
  scrollbar-width: none;
  box-sizing: border-box;
}

.base {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 99;
  width: 100vw;
  height: 100vh;
  background: url(/UI/homeBJ.png) no-repeat;
  background-size: 100% 100%;
  text-overflow: ellipsis;
}


.title {
  width: 1920px;
  height: 91px;
  background: url(/UI/titleBack.png) no-repeat;
  background-size: cover;
  display: flex;
  justify-content: space-between;
}

.title-left {
  margin-left: 54px;
  width: 336px;
  display: flex;
  justify-content: space-between;
  color: white;
  font-size: 20px;
  line-height: 91px;
  text-align: center;
}

.title-right {
  margin-right: 54px;
  width: 400px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: white;
  font-size: 20px;
  line-height: 91px;
  text-align: center;
}

.right-icon {
  width: 176px;
  display: flex;
  justify-content: space-between;
}

.icon-button {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  cursor: pointer;
}

.icon-button:before {
  content: "" !important
}

.bodybody {
  width: 1872px;
  margin-left: 24px;
  margin-top: 39px;
}

.body-top {
  width: 100%;
  height: 600px;
  display: flex;
  justify-content: space-between;
}

.top-left {
  width: 452px;
  height: 601px;
  background: url(/UI/topBack1.png) no-repeat;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.table-one-title {
  margin-top: 65px;
  width: 400px;
  height: 66px;
  background: url(/UI/tableOT.png) no-repeat;
  background-size: 100% 100%;
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
}

.box-one-title {
  width: 400px;
  height: 36px;
  background: url(/UI/box-one-t.png) no-repeat;
  display: flex;
  justify-content: space-around;
  font-weight: 500;
  font-size: 16px;
  color: rgba(255, 255, 255, 0.85);
  line-height: 36px;
}

.box-one-content {
  max-height: 372px;
  display: flex;
  flex-direction: column;
  overflow: auto;
  color: white;
}

.box-one-item {
  width: 380px;
  min-height: 62px;
  background: url(/UI/box-one-b.png) no-repeat;
  display: flex;
  justify-content: center;
  align-items: center;
  text-align: left;
}

.box-one-item2 {
  width: 380px;
  min-height: 62px;
  display: flex;
  justify-content: center;
  align-items: center;
  text-align: left;
}

.mid {
  width: 920px;
  height: 600px;
  background: url(/UI/mapBack1.png) no-repeat;
  background-size: 100% 100%;
  position: relative;
}

.background2 {
  margin-top: 20px;
  margin-left: 110px;
  width: 703px;
  height: 579px;
  background: url(/UI/back2.png) no-repeat;
  background-size: 100% 100%;
  position: absolute;
  left: 0;
}

.background3 {
  margin-left: 40px;
  width: 802px;
  height: 822px;
  background: url(/UI/back3.png) no-repeat;
  background-size: 100% 100%;
  position: absolute;
  left: 0;
  pointer-events: none;
}

.dot-title {
  background: url(/UI/dot-title.png) no-repeat;
  width: 68px;
  height: 31px;
  position: absolute;
  top: 255px;
  left: 515px;
  padding-top: 3px;
  padding-left: 10px;
  font-size: 14px;
  color: #FFFFFF;
  cursor: pointer;
}


@keyframes moveUpDown {
  0% {
    transform: translateY(0);
  }

  50% {
    transform: translateY(-10px);
  }

  100% {
    transform: translateY(0);
  }
}

.dot-top {
  position: absolute;
  top: 300px;
  left: 530px;
  width: 36px;
  height: 54px;
  background: url(/UI/dot-top.png) no-repeat;
  animation: moveUpDown 2s infinite;
  cursor: pointer;
}

.dot-bottom {
  position: absolute;
  top: 350px;
  left: 530px;
  width: 37px;
  height: 24px;
  background: url(/UI/dot-bottom.png) no-repeat;
}


.top-right {
  width: 452px;
  height: 601px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.right-one {
  width: 452px;
  height: 291px;
  background: url(/UI/topBack2.png) no-repeat;
  background-size: 100% 100%;
}

.right-two {
  width: 452px;
  height: 291px;
  background: url(/UI/topBack3.png) no-repeat;
  background-size: 100% 100%;
}

.table-two-title {
  margin-top: 45px;
  margin-left: 41px;
  width: 373px;
  height: 65px;
  background: url(/UI/tableTT.png) no-repeat;
  background-size: 100% 100%;
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
}

.right-two-box {
  margin-top: -40px;
  width: 452px;
  height: 260px;
}

.body-bottom {
  width: 100%;
  height: 317px;
  margin-top: 20px;
  display: flex;
  justify-content: space-between;
}

.bottom-left {
  width: 452px;
  height: 317px;
  background: url(/UI/topBack4.png) no-repeat;
  display: flex;
}

.left-one-box {
  margin-top: 45px;
  margin-left: 20px;
  width: 180px;
  height: 250px;
}

.bottom-mid {
  width: 922px;
  height: 317px;
  background: url(/UI/topBack5.png) no-repeat;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.bottom-box {
  margin-top: 58px;
  height: 216px;
  overflow-x: hidden;
  overflow-y: scroll;
  color: white;
}

.bottom-box table thead {
  width: 880px;
  height: 36px;
  font-size: 15px;
  background: url(/UI/box-two-t.png) no-repeat;
  background-size: 100% 100%;
  z-index: 10;
  position: relative;
}

.ottom-box table tbody {
  height: 180px;
  overflow: auto;
  z-index: 10;
  position: relative;
}

.box-two-item {
  height: 30px;
  text-align: center;
  background: url(/UI/box-two-b.png);
  position: relative;
}

.box-two-item2 {
  height: 30px;
  text-align: center;
  position: relative;
}

.bottom-right {
  width: 452px;
  height: 317px;
  background: url(/UI/topBack6.png) no-repeat;
}

.bottom-right-content {
  margin-top: 67px;
  height: 202px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
}

.bottom-right-box {
  width: 360px;
  display: flex;
  justify-content: space-between;
}

.box-mid-top {
  text-align: left;
  font-size: 32px;
  color: rgba(255, 255, 255, 0.85);
  line-height: 48px;
}

.box-mid-bottom {
  width: 120px;
  text-align: left;
  color: rgba(255, 255, 255, 0.65);
  line-height: 23px;
}

.tip {
  width: 268px;
  height: 176px;
  background: url(/UI/tip-back.png) no-repeat;
  position: absolute;
  bottom: 120px;
  right: 80px;
}

.tip-close {
  width: 20px;
  height: 20px;
  position: absolute;
  top: 20px;
  right: 16px;
  cursor: pointer;
}

.tip-title {
  margin-top: 20px;
  margin-left: 20px;
  font-weight: 500;
  font-size: 24px;
  color: #28A9FA;
}

.tip-content {
  margin-top: 10px;
  margin-left: 10px;
  display: flex;
  flex-direction: column;
}

.tip-item {
  width: 250px;
  display: flex;
  align-items: center;
  justify-content: space-around;
  color: rgba(255, 255, 255, 0.87);
}


/* 滚动条 */
/* 修改垂直滚动条 */
::-webkit-scrollbar {
  width: 8px;
  /* 修改宽度 */
}

/* 修改滚动条轨道背景色 */
::-webkit-scrollbar-track {
  background-color: #041D3D;
}

/* 修改滚动条滑块颜色 */
::-webkit-scrollbar-thumb {
  background-color: #228BCF;
  border-radius: 5px;
}


.bottom-mid-box {
  margin-top: -30px;
  margin-left: 20px;
  position: relative;
}

.bottom-mid-title {
  margin-top: 57px;
  width: 880px;
  height: 36px;
  background: url(/UI/box-two-t.png) no-repeat;
  display: flex;
  justify-content: space-around;
  text-align: center;
  line-height: 36px;
  color: rgba(255, 255, 255, 0.85);
}

.bottom-mid-content {
  width: 880px;
  max-height: 180px;
  display: flex;
  flex-direction: column;
  overflow-x: hidden;
  overflow-y: auto;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.85);
}

.bottom-mid-item {
  width: 880px;
  min-height: 30px;
  background: url(/UI/box-two-b.png);
  display: flex;
  justify-content: space-around;
  line-height: 30px;
}

.bottom-mid-item2 {
  width: 880px;
  min-height: 30px;
  display: flex;
  justify-content: space-around;
  line-height: 30px;
}

.bLeft-right-box {
  margin-top: 70px;
  margin-left: 10px;
  width: 180px;
  height: 200px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.bLeft-right-content {
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr 1fr;
  gap: 0;
  width: 180px;
  height: 46px;
}

.BLR-top {
  font-weight: 500;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.85);
}

.BLR-bottom {
  font-weight: bold;
  font-size: 16px;
}

.ball-box {
  margin-top: 50px;
  display: flex;
  flex-direction: column;
  height: 240px;
  justify-content: space-around;
}

.ball {
  width: 12px;
  height: 12px;
  border-radius: 50%;
}
</style>

<style scoped>
.Moclass {
  transform: scale(0.77, 0.8);
  margin-left: 200px;
  margin-top: 80px;

  position: fixed;
  top: 0;
  left: 0;
  z-index: 999;
}

.MoindexOpen {
  transform: scale(1);
  margin-left: 0px;
  margin-top: 0px;
}
</style>

<template>
    <div class="echIndex">
        <div class="tabs-box">
            <div class="tabs" v-for="(item, index) in tabsList" :key="index" :class="tabIndex == index ? 'tabsAct' : ''"
                @click="initTabs(index)">
                <span>{{ item }}</span>
            </div>
        </div>
        <div class="echMeter" ref="echMeter"></div>
    </div>
</template>

<script setup lang='ts'>
import * as echarts from 'echarts';
import { getUnitCountListApi } from '@iot/api/FireHost/echHost';



const tabIndex = ref(0)
const tabsList = ['告警', '排名'];
const params = reactive({
    pageNo: 1,
    pageSize: 10,
    unitType: 1
});
const initTabs = async (index: number) => {
    tabIndex.value = index;
    params.unitType = index + 1;

    const res = await getUnitCountListApi(params)
    initEcharts([...Object.keys(res)], [...Object.values(res)].reverse())
}


const echMeter = ref<HTMLElement | null>(null);
const initEcharts = (dataX: any, myData: any) => {
    let chartData = {
        color: '116,250,253',
        yAxisData: ['示例项目', '园区一', '园区二', '园区三', '园区四'],
        data: [20, 16, 18, 24, 26]
    };
    let max = Math.floor(Math.max(...myData) * 1.2);

    const myChart = echarts.init(echMeter.value);
    myChart.setOption({
        grid: {
            top: 30,
            left: 0,
            right: 0,
            bottom: 0,
            containLabel: true
        },
        xAxis: [{
            show: false,
            type: 'value',
            max,
            splitLine: {
                show: true,
                lineStyle: {
                    color: '#11456F'
                }
            },
            axisTick: {
                show: false,
            },
            axisLine: {
                lineStyle: {
                    color: '#0B5EA0',
                }
            },
            axisLabel: {
                margin: 0,
                textStyle: {
                    color: 'rgb(183,227,252)'
                }
            }
        }],
        yAxis: [{
            type: 'category',
            inverse: true,
            splitLine: {
                show: false,
            },
            axisTick: {
                show: false,
            },
            axisLine: {
                show: false,
            },
            axisLabel: {
                margin: 15,
                textStyle: {
                    fontSize: 12,
                    color: '#fff'
                }
            },
            data: dataX
        }, {
            show: true,
            type: 'category',
            axisTick: 'none',
            axisLine: 'none',
            axisLabel: {
                align: 'left',
                textStyle: {
                    fontSize: 14,
                    fontWeight: 'bold',
                    color: 'rgba(255,255,255,0.85)'
                }
            },
            data: myData
        }],
        tooltip: {
            show: false
        },
        series: [{
            name: '',
            type: 'bar',
            barWidth: 5,
            barGap: '-100%',
            label: {
                show: false
            },
            itemStyle: {
                color: {
                    type: 'linear',
                    x: 0,
                    y: 0,
                    x2: 1,
                    y2: 0,
                    colorStops: [{
                        offset: 0,
                        color: `rgba(${'116,250,253'},.5)`
                    }, {
                        offset: 1,
                        color: `rgba(${'84, 162, 247'},.9)`
                    }]
                },
                borderRadius: [5, 5, 5, 5],
            },

            zlevel: 2,
            data: chartData.data,
        }, {
            name: '',
            type: 'bar',
            barWidth: 10,
            barGap: '-150%',
            label: {
                show: false
            },
            showBackground: true,
            backgroundStyle: {
                color: 'transparent',
                borderWidth: 0,
                borderColor: 'rgba(7,96,196)'
            },
            itemStyle: {
                color: {
                    type: 'linear',
                    x: 0,
                    y: 0,
                    x2: 1,
                    y2: 0,
                    colorStops: [{
                        offset: 0,
                        color: `rgba(22,60,95,0)`
                    }, {
                        offset: .5,
                        color: `rgba(22,60,95,.9)`
                    }]
                },
                borderWidth: 5,
                borderColor: 'transparent'
            },
            data: new Array(chartData.data.length).fill(max)
        }]
    })

}

onMounted(() => {
    initTabs(0)
})

</script>

<style scoped lang="scss">
.echIndex {
    width: 100%;
    height: 100%;
    padding: 10px 15px;
    box-sizing: border-box;
}

.tabs-box {
    width: 100%;
    height: 40px;
    line-height: 40px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    box-sizing: border-box;

    .tabs {
        cursor: pointer;
        width: 200px;
        height: 100%;
        text-align: center;
        background: url('@iot/assets/imgs/echHost/tab.png') 100% 100%;
    }

    .tabsAct {
        color: #1DCEFF;
        background: url('@iot/assets/imgs/echHost/tabAct.png') 100% 100%;
    }
}

.echMeter {
    width: 100%;
    height: calc(100% - 40px);
    box-sizing: border-box;
}
</style>

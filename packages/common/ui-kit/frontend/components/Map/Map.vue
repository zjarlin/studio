<template>
    <el-card shadow="never" :body-style="{ padding: '10px' }">
        <el-form :model="form" :rules="formRules" style="display: flex;justify-content: space-between;flex-wrap: wrap;">
            <el-form-item label="省" prop="provinces" style="flex: 1;">
                <el-select v-model="form.provinces" @change="state.loadCities" placeholder="请选择">
                    <el-option v-for="item in state.provinces" :key="item.value" :label="item.label"
                        :value="item.value" />
                </el-select>
            </el-form-item>
            <el-form-item label="市" prop="city" style="flex: 1;">
                <el-select v-model="form.city" @change="state.loadDistricts" placeholder="请选择">
                    <el-option v-for="item in state.cities" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
            </el-form-item>
            <el-form-item label="区/县" prop="district" style="flex: 1;">
                <el-select v-model="form.district" @change="state.loadAddress" placeholder="请选择">
                    <el-option v-for="item in state.districts" :key="item.value" :label="item.label"
                        :value="item.value" />
                </el-select>
            </el-form-item>
            <!-- 地址 -->
            <el-form-item label="设备地址" prop="address" style="width: 100%;">
                <el-select v-model="form.address" clearable filterable remote placeholder="请输入详细地址"
                    @clear="clearLocation"
                    :remote-method="state.searchAddress" :loading="loading" style="width: 100%">
                    <el-option v-for="item in addrList" :key="item.id" :label="`${item.address + item.name}`"
                        :value="`${item.address + item.name}`" />
                </el-select>
            </el-form-item>
        </el-form>

        <div class="map" ref="container"></div>
    </el-card>
</template>

<!-- 墨！草木有本心、何须美人折 -->

<script setup lang='ts'>
import AMapLoader from '@amap/amap-jsapi-loader';
import { ElMessage } from 'element-plus';
import { nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';

defineOptions({ name: 'Map' })


const props = defineProps({
    active: { type: Boolean, default: true },
    lnglat: {
        type: Object,
    },
    required: {
        type: Boolean,
        default: false,
    },
})


const form = reactive({
    provinces: '',
    city: '',
    district: '',
    address: props.lnglat?.address ?? '',
    lng: props.lnglat?.lng ?? '',
    lat: props.lnglat?.lat ?? ''
});

const formRules = reactive({
    provinces: [
        { required: false, message: '请选择省', trigger: 'change' }
    ],
    city: [
        { required: false, message: '请选择市', trigger: 'change' }
    ],
    district: [
        { required: false, message: '请选择区/县', trigger: 'change' }
    ],
    address: [
        { required: props.required, message: '请输入地址', trigger: 'blur' }
    ]
})



declare global {
    interface Window {
        _AMapSecurityConfig: {
            securityJsCode: string;
        };
    }
}

window._AMapSecurityConfig = {
    securityJsCode: '8fbaac82ecd3daac9b0bf2440633c577' // 请替换为您的安全密钥
};

const container = ref(null);
const addrList: any = ref([]);
const loading = ref(false);
const state: any = reactive({
    map: null,
    geocoder: null, // 地理编码器
    marker: null, // 点标记
    selectedLocation: reactive({
        lng: '',
        lat: '',
        province: '',
        city: '',
        district: '',
        address: '',
    }),
    searchAddress: (_keyword: string) => { },
    loadCities: () => { },
    provinces: ref([]), // 省份数据
    cities: ref([]), // 市数据
    districts: ref([]), // 区/县数据
    selectedProvince: ref(''),
    selectedCity: ref(''),
    selectedDistrict: ref(''),
    searchText: ref(''),
    searchResults: ref([])
});


const initMap = async () => {
    const AMap = await AMapLoader.load({
        key: 'f12c54b6eaa4a8ed16e49b750f92804f', // 请替换为您的key
        version: '2.0',
        plugins: ["AMap.Geocoder", "AMap.DistrictSearch", "AMap.AutoComplete"], //需要使用的的插件列表，如比例尺'AMap.Scale'，支持添加多个如：['...','...']
    });
    if (!container.value) return;

    state.map = await new AMap.Map(container.value, {
        viewMode: '3D',
        pitch: 60,
        resizeEnable: true,
        zoom: 15, // 初始化地图级别
        center: [116.397428, 39.90923], // 初始化地图中心点位置
    });

    state.geocoder = new AMap.Geocoder({
        city: '中国'
    });

    const reverseGeocode = (lng, lat) => {
        if (!state.geocoder) return;

        state.geocoder.getAddress([lng, lat], (status, result) => {
            console.log(status, result);

            if (status === 'complete' && result.regeocode) {
                const addressComponent = result.regeocode.addressComponent;
                state.selectedLocation.address = result.regeocode.formattedAddress;
                state.selectedLocation.province = addressComponent.province;
                state.selectedLocation.city = addressComponent.city || addressComponent.province;
                state.selectedLocation.district = addressComponent.district;

                form.provinces = addressComponent.province;
                form.city = addressComponent.city || addressComponent.province;
                form.district = addressComponent.district;
                form.address = result.regeocode.formattedAddress;
                form.lng = lng;
                form.lat = lat;

                // 更新省市区选择器
                state.map.panTo([lng, lat]);
            } else {
                ElMessage.info(`未找到地址信息-${status}！`,);
            }
        });
    };

    const handleMapClick = (e, updateAddress = true) => {
        console.log(e);
        state.map.panTo([e.lnglat.lng, e.lnglat.lat]);


        state.selectedLocation.lng = e.lnglat.lng;
        state.selectedLocation.lat = e.lnglat.lat;
        form.lng = e.lnglat.lng;
        form.lat = e.lnglat.lat;


        if (state.marker) {
            state.map.remove(state.marker);
        }


        state.marker = new AMap.Marker({
            position: [state.selectedLocation.lng, state.selectedLocation.lat],
            map: state.map
        });


        if (updateAddress) {
            reverseGeocode(state.selectedLocation.lng, state.selectedLocation.lat);
        }
    };


    state.map.on('click', handleMapClick);

    return { AMap, handleMapClick };
};

const useAmap = async () => {
    const mapContext = await initMap();
    if (!mapContext) return;
    const { AMap, handleMapClick } = mapContext;

    const loadProvinces = () => {
        const districtSearch = new AMap.DistrictSearch({
            // 关键字对应的行政区级别，country表示国家
            level: 'country',
            //  显示下级行政区级数，1表示返回下一级行政区
            subdistrict: 1,
            extensions: 'base',
        })
        // 搜索所有省
        districtSearch.search('中国', (status, result) => {
            // 查询成功时，result即为对应的行政区信息
            if (status === 'complete' && result.districtList) {
                state.provinces = result.districtList[0].districtList.map(item => {
                    return {
                        value: item.name,
                        label: item.name,
                        adcode: item.adcode
                    }
                })
            }
        })
    }; loadProvinces()

    state.loadCities = (provinceName) => {
        state.cities = '';
        form.district = '';
        form.address = '';

        const districtSearch = new AMap.DistrictSearch({
            // 关键字对应的行政区级别，country表示国家
            level: 'province',
            //  显示下级行政区级数，1表示返回下一级行政区
            subdistrict: 1,
            extensions: 'base',
        })
        districtSearch.search(provinceName, (status, result) => {

            // 查询成功时，result即为对应的行政区信息
            if (status === 'complete' && result.districtList) {
                console.log(result);
                state.map.setCenter([result.districtList[0].center.lng, result.districtList[0].center.lat]);
                state.cities = result.districtList[0].districtList.map(item => {
                    return {
                        value: item.name,
                        label: item.name,
                        adcode: item.adcode
                    }
                })
            }
        })
    };

    state.loadDistricts = (cityName) => {
        state.districts = '';
        form.address = '';

        const districtSearch = new AMap.DistrictSearch({
            // 关键字对应的行政区级别，country表示国家
            level: 'city',
            //  显示下级行政区级数，1表示返回下一级行政区
            subdistrict: 1,
            extensions: 'base',
        })
        districtSearch.search(cityName, (status, result) => {
            // 查询成功时，result即为对应的行政区信息
            if (status === 'complete' && result.districtList) {
                console.log(result);
                state.map.setCenter([result.districtList[0].center.lng, result.districtList[0].center.lat]);

                state.districts = result.districtList[0].districtList.map(item => {
                    return {
                        value: item.name,
                        label: item.name,
                        adcode: item.adcode
                    }
                })
            }
        })
    };

    state.loadAddress = (districtName) => {
        form.address = '';

        const districtSearch = new AMap.DistrictSearch({
            // 关键字对应的行政区级别，country表示国家
            level: 'district',
            //  显示下级行政区级数，1表示返回下一级行政区
            subdistrict: 1,
            extensions: 'base',
        })
        districtSearch.search(districtName, (status, result) => {
            // 查询成功时，result即为对应的行政区信息
            if (status === 'complete' && result.districtList) {
                console.log(result);
                state.map.setCenter([result.districtList[0].center.lng, result.districtList[0].center.lat]);
            }
        })
    };

    state.searchAddress = (keyword) => {
        loading.value = true;
        if (keyword) {
            const autoComplete = new AMap.AutoComplete({ city: form.district });

            autoComplete.search(keyword, (status, result) => {
                if (status === 'complete' && result.info === 'OK') {
                    addrList.value = result.tips
                }
            });
            loading.value = false;
        }
    }

    const lng = props.lnglat?.lng;
    const lat = props.lnglat?.lat;
    if (lng != null && lat != null && String(lng).trim() !== '' && String(lat).trim() !== '') {
        const longitude = Number(lng);
        const latitude = Number(lat);
        if (Number.isFinite(longitude) && Number.isFinite(latitude)
            && Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90) {
            handleMapClick({ lnglat: { lng: longitude, lat: latitude } }, false)
        }
    }

};

const clearLocation = () => {
    form.address = '';
    form.lng = '';
    form.lat = '';
    state.selectedLocation.address = '';
    state.selectedLocation.lng = '';
    state.selectedLocation.lat = '';
    if (state.marker && state.map) {
        state.map.remove(state.marker);
        state.marker = null;
    }
}

defineExpose({ form })




let initializing = false;
let disposed = false;
const activateMap = async () => {
    await nextTick();
    if (disposed || !props.active || initializing || !container.value) return;
    if (state.map) { state.map.resize(); return; }
    initializing = true;
    try {
        await useAmap();
    } finally {
        initializing = false;
    }
};
watch(() => props.active, activateMap, { flush: 'post' });
onMounted(activateMap);

onUnmounted(() => {
    disposed = true;
    if (state.map) {
        state.map.destroy();
    }
})

</script>

<style scoped>
.el-form-item {
    margin-right: 10px;
}

.map {
    width: 100%;
    height: 400px;
    border: aqua 1px solid;
    box-sizing: border-box;
}
</style>

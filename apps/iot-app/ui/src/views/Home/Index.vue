<template>
  <ContentWrap>
    <div class="home-toolbar">
      <strong> 可视化大屏(驾驶舱) </strong>
      <div class="home-toolbar__actions">
        <el-button type="primary" @click="F11">
          <Icon class="mr-5px" icon="ep:full-screen" /> 全屏展示
        </el-button>
        <el-button type="primary" @click="handleGenerateLink(comName)">
          <Icon class="mr-5px" icon="fa-solid:link" /> 生成链接
        </el-button>
      </div>
    </div>
  </ContentWrap>
  <el-row :gutter="20" class="home-grid mt--5px">
    <el-col :span="3" :xs="24" :sm="6" :md="4" :lg="3">
      <ContentWrap class="home-projects">
        <div>
          <header class="flex items-center my-5px">
            <span
              class="mr-5px"
              style="width: 3px; height: 15px; background-color: #3472fa; display: inline-block"
            ></span>
            <strong>项目目录</strong>
          </header>
          <el-menu @select="handleCom" class="el-menu-vertical-demo">
            <el-menu-item
              :index="item.indexCom"
              v-for="item in classProject"
              :key="item.id"
              style="padding-left: 10px"
            >
              <!-- ep:list -->
              <Icon class="mr-3px" icon="fa-solid:clipboard" />
              <span class="project-menu-item__label">{{ item.name }}</span>
              <el-tag class="project-menu-item__type" type="primary" effect="plain" size="small"
                >项目</el-tag
              >
            </el-menu-item>
          </el-menu>
        </div>
      </ContentWrap>
    </el-col>
    <el-col :span="21" :xs="24" :sm="18" :md="20" :lg="21">
      <component v-if="IsComponent" :is="IsComponent" ref="IsChildRef" />
      <ContentWrap v-else class="home-canvas flex justify-center items-center">
        <el-empty description="暂无" :image-size="200" />
      </ContentWrap>
    </el-col>
  </el-row>
</template>

<script lang="ts" setup>
import EchFire from './echCom/fireHost/index.vue'
import GHome from '../GHome/index.vue'
import { useRoute } from 'vue-router'
import * as projectApi from '@/api/equipment/project'

const route: any = useRoute()
console.log(route)
const message = useMessage() // 消息弹窗

const classProject: any = ref([])
const getProject = async () => {
  classProject.value = await projectApi.getProjectSimpleList()
  classProject.value.sort((a, b) => {
    return (a.sort ?? 0) - (b.sort ?? 0)
  })
  const echName = ['智慧物联网', '智慧消防']
  localStorage.setItem('echNameData', JSON.stringify(echName))

  classProject.value.forEach((element) => {
    // console.log('111111111', element);
    if (element.name == '智慧物联网') {
      element.indexCom = 'GHome'
    } else if (element.name == '消防主机可视化项目') {
      element.indexCom = 'EchFire'
    } else {
      element.indexCom = element.name
    }
  })
  // if (classProject.value[0].name == '智慧物联网') {
  //   handleCom('GHome')
  // }
}
getProject()

const comName: any = ref(null)
const IsComponent: any = ref(null)
const IsChildRef = ref()
const handleCom = async (val: string) => {
  console.log(val)

  comName.value = val
  switch (val) {
    case 'EchFire':
      IsComponent.value = EchFire
      break
    case 'GHome':
      IsComponent.value = GHome
      break
    default:
      IsComponent.value = null
      break
  }
}

const F11 = () => {
  IsChildRef.value.fullScreen()
}

const handleGenerateLink = (articleID) => {
  let { origin } = window.location
  let { pathname } = window.location
  // console.log(val, '复制链接')
  // let url = window.location.href
  let url = `${origin + pathname}?Com=${articleID}`
  let inputNode = document.createElement('input')
  inputNode.value = url
  document.body.appendChild(inputNode)
  inputNode.select()
  document.execCommand('Copy')
  inputNode.className = 'oInput'
  inputNode.style.display = 'none'
  message.success('生成链接成功')
}

onMounted(async () => {
  // console.log(route.query.Com)
  if (route.query.Com) {
    await handleCom(route.query.Com)
    F11()
  }
})
</script>

<style scoped>
.home-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.home-toolbar__actions {
  display: flex;
  flex: none;
}

.home-projects,
.home-canvas {
  height: 80vh;
}

.home-canvas {
  margin-left: -12px;
}

.el-menu--vertical:not(.el-menu--collapse):not(.el-menu--popup-container) .el-menu-item {
  padding: 0;
}

.project-menu-item__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-menu-item__type {
  flex: none;
  height: 20px;
  line-height: 18px;
  margin-left: auto;
  padding: 0 5px;
}

@media (max-width: 767px) {
  .home-toolbar {
    align-items: flex-start;
    flex-direction: column;
  }

  .home-toolbar__actions {
    width: 100%;
  }

  .home-toolbar__actions :deep(.el-button) {
    flex: 1;
    min-width: 0;
  }

  .home-grid {
    row-gap: 12px;
    margin-right: 0 !important;
    margin-left: 0 !important;
  }

  .home-grid > :deep(.el-col) {
    padding-right: 0 !important;
    padding-left: 0 !important;
  }

  .home-projects {
    height: 240px;
  }

  .home-projects :deep(.el-card__body) {
    height: 100%;
    overflow-y: auto;
  }

  .home-canvas {
    height: 60vh;
    margin-left: 0;
  }
}
</style>

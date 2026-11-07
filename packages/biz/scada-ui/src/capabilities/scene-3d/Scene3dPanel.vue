<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  CAMERA_MODES,
  CRUISE_KINDS,
  SUBMODEL_ANIMATIONS,
  WORLD_FEATURES,
  advanceAnimation,
  advanceCruise,
  cameraTransform,
  defineCruise,
  defineSubModel,
  defineWorld
} from './scene-3d.mjs'
// 逆向 RealSCADA 后的命令协议与真实控件类型（见 three/ 与 refs/3d-contract.md）。
import { COMMAND_TYPES, commandName, normalizeCommand } from '../../three/commands.mjs'
import { CONTROL_TYPES, resolveControlType, thirdPersonIntent } from '../../three/scene.mjs'
import { applyPanelData, applyPanelVisibility, applySetPanel, definePanel, panelInitPos } from '../../three/panel.mjs'
import { limitBands, parseLimitConf } from '../../three/rechart.mjs'

const { t } = useI18n()

const world = defineWorld({ view: { mode: CAMERA_MODES.ORBIT, distance: 10, target: [0, 0, 0] } })
const cameraMode = ref(CAMERA_MODES.ORBIT)
const angle = ref(0)
const elapsed = ref(0)

const camera = computed(() => cameraTransform(world, cameraMode.value, { angle: (angle.value * Math.PI) / 180, distance: 10, eye: [0, 2, 6] }))

// 巡航
const cruiseKind = ref(CRUISE_KINDS.TRAJECTORY)
const cruise = computed(() =>
  defineCruise({ kind: cruiseKind.value, points: [[0, 0, 0], [5, 0, 0], [10, 0, 0]], dwellMillis: 1000, durationMillis: 2000 })
)
const cruiseState = computed(() => advanceCruise(cruise.value, elapsed.value))

// 子模型与动画
const sub = defineSubModel({
  id: 'pump',
  animations: [
    { kind: SUBMODEL_ANIMATIONS.ROTATE, axis: 'y', degrees: 360, durationMillis: 1000, loop: true },
    { kind: SUBMODEL_ANIMATIONS.BLINK, intervalMillis: 500, durationMillis: null }
  ]
})
const animationStates = computed(() => sub.animations.map((animation) => advanceAnimation(animation, elapsed.value)))

function step() {
  elapsed.value += 250
}

function reset() {
  elapsed.value = 0
  angle.value = 0
}

// 真实控件类型（RealSCADA controlType 0..4）
const controlType = ref(CONTROL_TYPES.ORBIT)
const controlMeta = computed(() => resolveControlType(controlType.value))
const walkKeys = ref({ w: true, shift: false })
const character = computed(() => thirdPersonIntent(walkKeys.value))

// 3D 内置面板：按模型挂载、可融合窗口/模板与批量显隐
const panels = ref([definePanel({ attach: 'pump-1', wintitle: '1号泵', templatename: 'device-card', vals: { flow: 0 } })])
const panelAttach = ref('pump-1')
const attachPos = computed(() => panelInitPos([0, 0, 0], [1, 2, 1]))
const visibleCount = computed(() => panels.value.filter((item) => item.show).length)
function pushPanelData() {
  panels.value = applyPanelData(panels.value, [{ attach: panelAttach.value, vals: { flow: Number((Math.random() * 100).toFixed(1)) } }])
}
function togglePanels() {
  const show = visibleCount.value === 0
  panels.value = applyPanelVisibility(panels.value, [], show)
}
function addPanel() {
  panels.value = applySetPanel(panels.value, { attach: `panel-${panels.value.length + 1}`, wintitle: '新面板' })
}

// 命令协议：把命令号折叠为宿主可执行动作
const commandType = ref(COMMAND_TYPES.SET_VISIBLE)
const commandSample = computed(() => {
  const samples = {
    [COMMAND_TYPES.SET_SCENE]: { type: COMMAND_TYPES.SET_SCENE, position: [0, 2, 6], controlTarget: [0, 0, 0] },
    [COMMAND_TYPES.SET_SCENE_SMOOTH]: { type: COMMAND_TYPES.SET_SCENE_SMOOTH, position: [0, 2, 6], controlTarget: [0, 0, 0], duration: 800 },
    [COMMAND_TYPES.SET_VISIBLE]: { type: COMMAND_TYPES.SET_VISIBLE, names: ['pump-1'], visible: true },
    [COMMAND_TYPES.PLAY_HISTORY]: { type: COMMAND_TYPES.PLAY_HISTORY, list: [[0, 0, 0], [5, 0, 0]] },
    [COMMAND_TYPES.CHANGE_CONTROL_TYPE]: { type: COMMAND_TYPES.CHANGE_CONTROL_TYPE, control: controlType.value, position: [0, 0, 25], characterPath: 'image/Xbot.glb' }
  }
  const sample = samples[commandType.value] ?? { type: commandType.value, names: ['pump-1'] }
  return normalizeCommand(sample)
})

// ReChart 越限色带（3D 内折线图）
const limitConf = ref('0;#f00;100;#00f')
const limit = computed(() => parseLimitConf(limitConf.value))
const bands = computed(() => limitBands(limitConf.value, 'gray'))
</script>

<template>
  <div class="scene-3d">
    <div class="panel">
      <div class="panel-head">{{ t('scada.scene3dWorld') }}</div>
      <div class="field"><span>{{ t('scada.scene3dFeatures') }}</span>
        <el-tag v-for="feature in WORLD_FEATURES" :key="feature" size="small" class="tag">{{ feature }}</el-tag>
      </div>
      <div class="subhead">{{ t('scada.scene3dCamera') }}</div>
      <div class="field"><span>{{ t('scada.scene3dMode') }}</span>
        <el-select v-model="cameraMode" size="small"><el-option v-for="value in Object.values(CAMERA_MODES)" :key="value" :value="value" :label="value" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.scene3dAngle') }}</span><el-input-number v-model="angle" :min="0" :max="360" size="small" /></div>
      <div class="mono box">eye={{ camera.eye.map((v) => Number(v).toFixed(2)).join(', ') }} → target={{ camera.target.join(', ') }}</div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.scene3dCruise') }}</div>
      <div class="field"><span>{{ t('scada.scene3dCruiseKind') }}</span>
        <el-select v-model="cruiseKind" size="small">
          <el-option :value="CRUISE_KINDS.WAYPOINT" :label="CRUISE_KINDS.WAYPOINT" />
          <el-option :value="CRUISE_KINDS.TRAJECTORY" :label="CRUISE_KINDS.TRAJECTORY" />
        </el-select>
      </div>
      <div class="row">
        <el-button size="small" type="primary" @click="step">{{ t('scada.scene3dStep') }}</el-button>
        <el-button size="small" @click="reset">{{ t('scada.resumeReset') }}</el-button>
      </div>
      <div class="stat">
        <span>{{ t('scada.scene3dElapsed') }}：{{ elapsed }}ms</span>
        <span>{{ t('scada.scene3dPosition') }}：{{ cruiseState.position.map((v) => Number(v).toFixed(1)).join(', ') }}</span>
        <span>{{ t('scada.scene3dDone') }}：{{ cruiseState.done ? t('scada.addressYes') : t('scada.addressNo') }}</span>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.scene3dSubModel') }}</div>
      <div class="mono box">{{ sub.id }} · {{ sub.position.join(', ') }} · scale {{ sub.scale.join('×') }}</div>
      <div class="subhead">{{ t('scada.scene3dAnimations') }}</div>
      <div v-for="(animation, index) in sub.animations" :key="index" class="anim">
        <el-tag size="small" type="info">{{ animation.kind }}</el-tag>
        <span class="mono">{{ JSON.stringify(animationStates[index]) }}</span>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.scene3dControlType') }}</div>
      <div class="field"><span>{{ t('scada.scene3dMode') }}</span>
        <el-select v-model="controlType" size="small">
          <el-option v-for="value in Object.values(CONTROL_TYPES)" :key="value" :value="value" :label="resolveControlType(value).label" />
        </el-select>
      </div>
      <div class="mono box">{{ controlMeta.label }} · {{ controlMeta.engineModule ?? '-' }} · {{ t('scada.scene3dKeepsCharacter') }}={{ controlMeta.keepsCharacter ? t('scada.addressYes') : t('scada.addressNo') }}</div>
      <div class="subhead">{{ t('scada.scene3dThirdPerson') }}</div>
      <div class="stat">
        <span>W/A/S/D → heading {{ character.heading.toFixed(2) }}</span>
        <span>{{ t('scada.scene3dWalk') }}：{{ character.running ? t('scada.scene3dRun') : t('scada.scene3dWalkLabel') }}</span>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.scene3dPanel') }}</div>
      <div class="row">
        <el-button size="small" @click="pushPanelData">{{ t('scada.scene3dPushData') }}</el-button>
        <el-button size="small" @click="togglePanels">{{ t('scada.scene3dToggleAll') }}</el-button>
        <el-button size="small" @click="addPanel">{{ t('scada.scene3dAddPanel') }}</el-button>
      </div>
      <div class="stat">
        <span>{{ t('scada.scene3dVisible') }}：{{ visibleCount }}/{{ panels.length }}</span>
        <span>{{ t('scada.scene3dAttachPos') }}：{{ attachPos.join(', ') }}</span>
      </div>
      <div v-for="item in panels" :key="item.attach" class="anim">
        <el-tag size="small" :type="item.show ? 'success' : 'info'">{{ item.attach }}</el-tag>
        <span class="mono">{{ item.wintitle }} · {{ JSON.stringify(item.vals) }}</span>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.scene3dCommand') }}</div>
      <div class="field"><span>{{ t('scada.scene3dType') }}</span>
        <el-select v-model="commandType" size="small">
          <el-option v-for="value in Object.values(COMMAND_TYPES)" :key="value" :value="value" :label="commandName(value) ?? String(value)" />
        </el-select>
      </div>
      <div class="mono box">{{ JSON.stringify(commandSample) }}</div>
      <div class="subhead">{{ t('scada.scene3dLimit') }}</div>
      <div class="field"><span>{{ t('scada.scene3dLimitConf') }}</span><el-input v-model="limitConf" size="small" /></div>
      <div class="stat">
        <span>{{ t('scada.scene3dLimit') }}：min={{ limit.min ?? '∞' }} / max={{ limit.max ?? '∞' }}</span>
      </div>
      <div class="mono box">{{ JSON.stringify(bands.map((b) => [b.from, b.to, b.color])) }}</div>
    </div>
  </div>
</template>

<style scoped>
.scene-3d {
  display: grid;
  grid-template-columns: 1fr 1fr 1.2fr;
  gap: 16px;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
}
.panel-head {
  font-weight: 600;
  margin-bottom: 8px;
}
.subhead {
  margin: 10px 0 6px;
  font-weight: 500;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  flex-wrap: wrap;
}
.field > span {
  min-width: 72px;
  color: var(--el-text-color-secondary);
}
.row {
  display: flex;
  gap: 8px;
  margin: 8px 0;
}
.tag {
  margin-right: 4px;
}
.stat {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.anim {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 12px;
}
.box {
  background: var(--el-fill-color-light);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 12px;
  word-break: break-all;
  margin-top: 8px;
}
.mono {
  font-family: monospace;
}
</style>

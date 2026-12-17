<script setup lang="ts">
import AssetChanges from '@scada-symbols/graphics/asset-history/AssetChanges.vue'
import AssetReferences from '@scada-symbols/graphics/asset-history/AssetReferences.vue'
import { useI18n } from '@scada-host/host/i18n.ts'
import {
    scadaClient,
    type ScadaResource,
    type ScadaResourceInput,
    type VariableReading
} from '@scada-host/workspace/desktop.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { useVisibilityPolling } from '@zjarlin/ui-foundation/vue/visibility-polling'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import {
    ScadaAssetService,
    ScadaRuntimeService,
    type ArchivedAssetPage,
    type ArchivedAssetView,
    type AssetVersionView,
    type DeviceOptionView,
    type DevicePointView,
    type VariableRuntime,
    type VariableTableIssue,
    type VariableTablePlan
} from '../../shared/index.ts'
import { ASSET_SORTS, visibleAssets } from '../capabilities/asset-filter/asset-filter.mjs'
import { assetCodeFromName, sharedAssetCodes } from './asset-key.mjs'
import ResourcePreview from './ResourcePreview.vue'
import VariableHistory from './VariableHistory.vue'
import VariableRuntimeControls from './VariableRuntimeControls.vue'

const props = defineProps<{ kind: 'VARIABLE' | 'FUNCTION' }>()
const emit = defineEmits<{ dirty: [value: boolean]; saving: [value: boolean] }>()
const { t } = useI18n()
const assetService = useService(ScadaAssetService)
const runtimeService = useService(ScadaRuntimeService)
const route = useRoute()
const router = useRouter()
const assets = ref<ScadaResource[]>([])
const readings = ref<VariableReading[]>([])
const runtime = ref<VariableRuntime>()
const runtimeDirty = ref(false)
const runtimeSaving = ref(false)
const assetSaving = ref(false)
const selected = ref<ScadaResource>()
// 变更历史面板：保存成功后重新拉取，保证面板与资产修订一致。
const changes = ref<InstanceType<typeof AssetChanges>>()
const editing = ref(false)
const busy = ref(false)
const initialized = ref(false)
const error = ref('')
const runtimeError = ref('')
/** 变量点表的计划与本行状态；计划只读，确认导入时才写入同一份文本。 */
const table = reactive({
    visible: false,
    text: '',
    plan: undefined as VariableTablePlan | undefined,
    deleteMissing: false,
    busy: false,
    error: ''
})
const recycle = reactive({
    visible: false,
    kind: 'VARIABLE' as ArchivedAssetView['kind'],
    rows: [] as ArchivedAssetView[],
    total: 0,
    page: 1,
    loading: false,
    saving: false,
    error: ''
})
let recycleRequest = 0
/** 变量与函数共用同一个点表对话框，只有词条按类型区分；端点归服务实现。 */
const tableLabels = computed(() =>
    props.kind === 'VARIABLE'
        ? { title: 'scada.variableTable', hint: 'scada.variableTableHint' }
        : { title: 'scada.functionTable', hint: 'scada.functionTableHint' }
)
const devices = ref<DeviceOptionView[]>([])
const points = ref<DevicePointView[]>([])
const baseline = ref('')
const form = reactive({
    code: '',
    name: '',
    type: 'number',
    source: 'INTERNAL',
    value: '0',
    deviceId: '',
    key: '',
    maxAgeMillis: 30000,
    historyEnabled: true,
    deadband: '0',
    intervalSeconds: '0',
    retentionDays: '0',
    unit: '',
    decimals: '',
    rangeMin: '',
    rangeMax: '',
    scale: '',
    offset: '',
    description: '',
    alarmLevel: '',
    alarmLolo: '',
    alarmLo: '',
    alarmHi: '',
    alarmHihi: '',
    alarmDeadband: '0',
    expression: '',
    api: '',
    path: '',
    params: 'x',
    paramTypes: '',
    body: '',
    returns: 'number'
})
const entries = computed(() => assets.value.filter((asset) => asset.kind === props.kind))
/** 变量来源选「接口取值」时的候选接口；资产状态里已含接口资产，不必另发请求。 */
const apiAssets = computed(() => assets.value.filter((asset) => asset.kind === 'API'))
// 一个租户最多 1000 个变量与函数，列表必须能检索与排序，而不是只靠滚动。
const query = ref('')
const sort = ref<'code' | 'name' | 'value'>('code')
const visibleEntries = computed(() =>
    visibleAssets(entries.value, { query: query.value, sort: sort.value, readings: readings.value })
)
const filtered = computed(() => visibleEntries.value.length !== entries.value.length)
const dirty = computed(() => editing.value && JSON.stringify(form) !== baseline.value)
// 历史曲线的量程与告警限：从选中位号的内容里取，模板里不做类型断言。
const selectedEngineering = computed(
    () =>
        (selected.value?.content.engineering as
            | { rangeMin?: number; rangeMax?: number }
            | undefined) ?? null
)
const selectedAlarm = computed(
    () =>
        (selected.value?.content.alarm as
            | { hihi?: number; hi?: number; lo?: number; lolo?: number }
            | undefined) ?? null
)
// 参数类型文本解析成契约对象；非法写法保持原样交给服务端按同一规则报错，界面不静默改写。
const functionParamTypes = computed<Record<string, string>>(() => {
    const result: Record<string, string> = {}
    for (const entry of form.paramTypes.split(',').map((item) => item.trim()).filter(Boolean)) {
        const [name, type] = entry.split(':').map((item) => item.trim())
        if (name && type) result[name] = type
    }
    return result
})
const selectedReading = computed(() =>
    readings.value.find((reading) => reading.id === selected.value?.id)
)
const draft = computed<ScadaResourceInput>(() => {
    const content: Record<string, unknown> =
        props.kind === 'FUNCTION'
            ? {
                params: form.params
                    .split(',')
                    .map((name) => name.trim())
                    .filter(Boolean),
                ...(Object.keys(functionParamTypes.value).length
                    ? { paramTypes: functionParamTypes.value }
                    : {}),
                body: form.body,
                returns: form.returns
            }
            : { type: form.type, source: form.source }
    if (props.kind === 'VARIABLE') {
        switch (form.source) {
            case 'INTERNAL':
                content.value =
                    form.type === 'number'
                        ? form.value.trim()
                            ? Number(form.value)
                            : NaN
                        : form.type === 'boolean'
                            ? form.value === 'true'
                            : form.value
                break
            case 'DEVICE':
                Object.assign(content, {
                    deviceId: form.deviceId,
                    key: form.key,
                    maxAgeMillis: form.maxAgeMillis
                })
                break
            case 'API':
                Object.assign(content, {
                    api: form.api,
                    path: form.path.trim(),
                    maxAgeMillis: form.maxAgeMillis
                })
                break
            case 'EXPRESSION':
                content.expression = form.expression
                break
        }
        // 只在非默认归档组态时写入 history，未使用归档配置的位号内容保持不变。
        const deadband = Number(form.deadband || 0)
        const intervalSeconds = Number(form.intervalSeconds || 0)
        const decimals = form.decimals.trim() === '' ? undefined : Number(form.decimals)
        const rangeMin = form.rangeMin.trim() === '' ? undefined : Number(form.rangeMin)
        const rangeMax = form.rangeMax.trim() === '' ? undefined : Number(form.rangeMax)
        // 换算系数 1 与偏移 0 是默认换算，写出来与留空等价，不写入内容。
        const scaleText = form.scale.trim()
        const scale = scaleText === '' ? undefined : Number(scaleText)
        const offsetText = form.offset.trim()
        const offset = offsetText === '' ? undefined : Number(offsetText)
        const configuredScale = scale !== undefined && scale !== 1 ? scale : undefined
        const configuredOffset = offset !== undefined && offset !== 0 ? offset : undefined
        if (
            form.unit.trim() !== '' ||
            decimals !== undefined ||
            rangeMin !== undefined ||
            rangeMax !== undefined ||
            configuredScale !== undefined ||
            configuredOffset !== undefined ||
            form.description.trim() !== ''
        ) {
            content.engineering = {
                ...(form.description.trim() !== '' ? { description: form.description.trim() } : {}),
                ...(form.unit.trim() !== '' ? { unit: form.unit.trim() } : {}),
                ...(decimals !== undefined ? { decimals } : {}),
                ...(rangeMin !== undefined ? { rangeMin } : {}),
                ...(rangeMax !== undefined ? { rangeMax } : {}),
                ...(configuredScale !== undefined ? { scale: configuredScale } : {}),
                ...(configuredOffset !== undefined ? { offset: configuredOffset } : {})
            }
        }
        const alarmNumbers: Record<string, number | undefined> = {}
        for (const [key, field] of [
            ['lolo', form.alarmLolo],
            ['lo', form.alarmLo],
            ['hi', form.alarmHi],
            ['hihi', form.alarmHihi],
            ['deadband', form.alarmDeadband]
        ] as const) {
            const text = String(field).trim()
            alarmNumbers[key] = text === '' ? undefined : Number(text)
        }
        const hasAlarmLimit = ['lolo', 'lo', 'hi', 'hihi'].some((key) => alarmNumbers[key] !== undefined)
        if (hasAlarmLimit || form.alarmLevel !== '') {
            content.alarm = {
                ...(form.alarmLevel !== '' ? { level: form.alarmLevel } : {}),
                ...(alarmNumbers.lolo !== undefined ? { lolo: alarmNumbers.lolo } : {}),
                ...(alarmNumbers.lo !== undefined ? { lo: alarmNumbers.lo } : {}),
                ...(alarmNumbers.hi !== undefined ? { hi: alarmNumbers.hi } : {}),
                ...(alarmNumbers.hihi !== undefined ? { hihi: alarmNumbers.hihi } : {}),
                ...(alarmNumbers.deadband ? { deadband: alarmNumbers.deadband } : {})
            }
        }
        const retentionDays = Number(form.retentionDays || 0)
        const hasDeadband = Number.isFinite(deadband) && deadband > 0
        const hasInterval = Number.isFinite(intervalSeconds) && intervalSeconds > 0
        const hasRetention = Number.isFinite(retentionDays) && retentionDays > 0
        if (!form.historyEnabled || hasDeadband || hasInterval || hasRetention) {
            content.history = {
                enabled: form.historyEnabled,
                ...(hasDeadband ? { deadband } : {}),
                ...(hasInterval ? { intervalSeconds } : {}),
                ...(hasRetention ? { retentionDays } : {})
            }
        }
    }
    return {
        id: selected.value?.id,
        expectedRevision: selected.value?.revision ?? '0',
        code: form.code.trim(),
        name: form.name.trim(),
        kind: props.kind,
        content
    }
})
/**
 * 新建时的标识由名称派生：编辑已有资产（`selected`）时一个字符都不动 ——
 * 那是落库值，服务端也会拒绝修改（`资产标识与类型不可修改`）。
 */
function syncCode() {
    if (selected.value) return
    const derived = assetCodeFromName(form.name, sharedAssetCodes(assets.value))
    if (derived !== form.code) form.code = derived
}
watch(() => form.name, syncCode, { flush: 'sync' })

let disposed = false
let loadId = 0
let pointId = 0

watch([dirty, runtimeDirty], ([asset, settings]) => emit('dirty', asset || settings))
watch([assetSaving, runtimeSaving], ([asset, settings]) => emit('saving', asset || settings))

function updateRuntime(state: VariableRuntime) {
    runtime.value = state
    readings.value = state.values
    runtimeError.value = state.errors?.join(' · ') ?? ''
}

function open(id: string) {
    selected.value = assets.value.find((asset) => asset.id === id && asset.kind === props.kind)
    editing.value = Boolean(selected.value || id === 'new')
    if (id && id !== 'new' && !selected.value) {
        error.value = t('scada.assetUnavailable')
        return
    }
    const asset = selected.value
    const config = asset?.content ?? {}
    Object.assign(form, {
        code: asset?.code ?? '',
        name: asset?.name ?? '',
        type: config.type ?? 'number',
        source: config.source ?? 'INTERNAL',
        value: String(config.value ?? 0),
        deviceId: config.deviceId ?? '',
        key: config.key ?? '',
        maxAgeMillis: config.maxAgeMillis ?? 30000,
        historyEnabled: (config.history as { enabled?: boolean } | undefined)?.enabled ?? true,
        deadband: String((config.history as { deadband?: number } | undefined)?.deadband ?? 0),
        intervalSeconds: String(
            (config.history as { intervalSeconds?: number } | undefined)?.intervalSeconds ?? 0
        ),
        retentionDays: String(
            (config.history as { retentionDays?: number } | undefined)?.retentionDays ?? 0
        ),
        unit: (config.engineering as { unit?: string } | undefined)?.unit ?? '',
        decimals: String((config.engineering as { decimals?: number } | undefined)?.decimals ?? ''),
        rangeMin: String((config.engineering as { rangeMin?: number } | undefined)?.rangeMin ?? ''),
        rangeMax: String((config.engineering as { rangeMax?: number } | undefined)?.rangeMax ?? ''),
        scale: String((config.engineering as { scale?: number } | undefined)?.scale ?? ''),
        offset: String((config.engineering as { offset?: number } | undefined)?.offset ?? ''),
        description: (config.engineering as { description?: string } | undefined)?.description ?? '',
        alarmLevel: (config.alarm as { level?: string } | undefined)?.level ?? '',
        alarmLolo: String((config.alarm as { lolo?: number } | undefined)?.lolo ?? ''),
        alarmLo: String((config.alarm as { lo?: number } | undefined)?.lo ?? ''),
        alarmHi: String((config.alarm as { hi?: number } | undefined)?.hi ?? ''),
        alarmHihi: String((config.alarm as { hihi?: number } | undefined)?.hihi ?? ''),
        alarmDeadband: String((config.alarm as { deadband?: number } | undefined)?.deadband ?? 0),
        // 资产内容来自数据库，字段类型不可信：文本字段一律 String() 归一，
        // 否则一条非字符串的旧数据会让整张表单的 trim() 在打开时就抛错。
        expression: String(config.expression ?? ''),
        api: String(config.api ?? ''),
        path: String(config.path ?? ''),
        params: (config.params as string[] | undefined)?.join(', ') ?? 'x',
        paramTypes:
            Object.entries((config.paramTypes as Record<string, string> | undefined) ?? {})
                .map(([name, type]) => `${name}:${type}`)
                .join(', ') ?? '',
        body: String(config.body ?? ''),
        returns: String(config.returns ?? 'number')
    })
    baseline.value = JSON.stringify(form)
}

async function choose(id: string) {
    if (busy.value) return
    await router.push({
        query: { ...route.query, asset: id, historyPage: undefined },
        hash: route.hash
    })
}

async function load() {
    const current = ++loadId
    busy.value = true
    error.value = ''
    try {
        const result = await scadaClient.scadaViews({ action: 'assets' })
        if (current !== loadId || disposed) return
        if (!result.assets) throw new Error(t('scada.assetUnavailable'))
        assets.value = result.assets
        open(typeof route.query.asset === 'string' ? route.query.asset : '')
    } catch (cause) {
        if (current === loadId && !disposed) error.value = String((cause as Error).message ?? cause)
    } finally {
        if (current === loadId) {
            busy.value = false
            initialized.value = true
        }
    }
}

async function reload() {
    if (dirty.value) {
        try {
            await ElMessageBox.confirm(t('scada.discardResource'), t('scada.confirmChange'), {
                type: 'warning'
            })
        } catch {
            return
        }
    }
    await load()
}

async function loadRecycle(page = recycle.page) {
    const requestId = ++recycleRequest
    const kind = recycle.kind
    recycle.loading = true
    recycle.error = ''
    try {
        const result: ArchivedAssetPage = await assetService.archived(kind, page, 20)
        if (requestId !== recycleRequest || kind !== recycle.kind) return
        recycle.rows = result.list ?? []
        recycle.total = Number(result.total ?? 0)
        recycle.page = page
    } catch (cause) {
        if (requestId !== recycleRequest || kind !== recycle.kind) return
        recycle.error = String((cause as Error).message ?? cause)
    } finally {
        if (requestId === recycleRequest) recycle.loading = false
    }
}

async function openRecycle() {
    recycle.kind = props.kind
    recycle.visible = true
    await loadRecycle(1)
}

async function changeRecycleKind(value: string | number | boolean | undefined) {
    if (value !== 'SCREEN' && value !== 'VARIABLE' && value !== 'FUNCTION') return
    recycle.kind = value
    recycle.rows = []
    recycle.total = 0
    await loadRecycle(1)
}

async function restoreArchived(asset: ArchivedAssetView) {
    const kind = recycle.kind
    try {
        await ElMessageBox.confirm(t('scada.recycleConfirm', { name: asset.name }), t('scada.confirmChange'), {
            type: 'warning'
        })
    } catch {
        return
    }
    if (kind !== recycle.kind) return
    recycle.saving = true
    busy.value = true
    assetSaving.value = true
    recycle.error = ''
    try {
        const result = await assetService.restore(asset.id, asset.revision)
        if (kind !== recycle.kind) return
        if (!result.assets?.some((entry) => entry.id === asset.id && entry.kind === kind)) {
            throw new Error(t('scada.assetUnavailable'))
        }
        assets.value = result.assets
        recycle.visible = false
        assetSaving.value = false
        await nextTick()
        ElMessage.success(t('scada.recycleDone'))
        if (kind === 'SCREEN') {
            void router.push({
                query: { ...route.query, tool: 'drawing', view: asset.code, asset: undefined },
                hash: route.hash
            })
        } else {
            open(asset.id)
            void router.replace({ query: { ...route.query, asset: asset.id }, hash: route.hash })
        }
    } catch (cause) {
        await loadRecycle(recycle.page)
        recycle.error = String((cause as Error).message ?? cause)
    } finally {
        recycle.saving = false
        busy.value = false
        assetSaving.value = false
    }
}

watch(
    () => props.kind,
    () => {
        recycleRequest++
        recycle.visible = false
        recycle.rows = []
        recycle.total = 0
        recycle.loading = false
        recycle.error = ''
    }
)

async function restoreVersion(changeId: string) {
    if (!selected.value || busy.value) return
    try {
        await ElMessageBox.confirm(t('scada.changeRestoreConfirm'), t('scada.confirmChange'), {
            type: 'warning'
        })
    } catch {
        return
    }
    const current = selected.value
    if (!current || busy.value) return
    busy.value = true
    assetSaving.value = true
    error.value = ''
    try {
        const version: AssetVersionView = await assetService.version(changeId, current.id)
        if (version.assetId !== current.id || version.code !== current.code || version.kind !== current.kind) {
            throw new Error(t('scada.assetUnavailable'))
        }
        const result = await scadaClient.scadaViews({
            action: 'save-asset',
            resource: {
                id: current.id,
                expectedRevision: current.revision,
                code: version.code,
                name: version.name,
                kind: current.kind,
                content: version.content
            }
        })
        if (!result.assets) throw new Error(t('scada.assetUnavailable'))
        assets.value = result.assets
        open(current.id)
        await changes.value?.reload()
        ElMessage.success(t('scada.changeRestoreDone'))
    } catch (cause) {
        error.value = String((cause as Error).message ?? cause)
    } finally {
        busy.value = false
        assetSaving.value = false
    }
}

async function save() {
    if (busy.value) return
    busy.value = true
    assetSaving.value = true
    error.value = ''
    try {
        if (
            props.kind === 'VARIABLE' &&
            form.source === 'INTERNAL' &&
            form.type === 'number' &&
            !Number.isFinite(draft.value.content.value)
        ) {
            throw new Error(t('scada.invalidVariableValue'))
        }
        // 接口变量没有接口或没有取值路径时保存必然取不到值，在对话框就拦住，不留给运行期报 MISSING。
        if (
            props.kind === 'VARIABLE' &&
            form.source === 'API' &&
            (!String(form.api).trim() || !form.path.trim())
        ) {
            throw new Error(t('scada.invalidVariableApi'))
        }
        if (
            props.kind === 'VARIABLE' &&
            form.historyEnabled &&
            form.deadband.trim() !== '' &&
            !Number.isFinite(Number(form.deadband))
        ) {
            throw new Error(t('scada.invalidDeadband'))
        }
        const intervalText = form.intervalSeconds.trim()
        const interval = Number(intervalText || 0)
        if (
            props.kind === 'VARIABLE' &&
            form.historyEnabled &&
            intervalText !== '' &&
            interval !== 0 &&
            (!Number.isInteger(interval) || interval < 1 || interval > 86400)
        ) {
            throw new Error(t('scada.invalidArchiveInterval'))
        }
        const retentionText = form.retentionDays.trim()
        const retentionDays = Number(retentionText || 0)
        if (
            props.kind === 'VARIABLE' &&
            retentionText !== '' &&
            retentionDays !== 0 &&
            (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650)
        ) {
            throw new Error(t('scada.invalidArchiveRetention'))
        }
        if (props.kind === 'FUNCTION' && form.paramTypes.trim() !== '') {
            const names = new Set(
                form.params
                    .split(',')
                    .map((name) => name.trim())
                    .filter(Boolean)
            )
            for (const entry of form.paramTypes.split(',').map((item) => item.trim()).filter(Boolean)) {
                const [name, type] = entry.split(':').map((item) => item.trim())
                if (!name || !type) throw new Error(t('scada.invalidParamTypes'))
                if (!names.has(name)) throw new Error(t('scada.invalidParamTypes'))
                if (!['number', 'string', 'boolean'].includes(type)) {
                    throw new Error(t('scada.invalidParamTypes'))
                }
            }
        }
        const decimalsText = form.decimals.trim()
        const decimals = decimalsText === '' ? undefined : Number(decimalsText)
        if (
            props.kind === 'VARIABLE' &&
            decimals !== undefined &&
            (!Number.isInteger(decimals) || decimals < 0 || decimals > 6)
        ) {
            throw new Error(t('scada.invalidDecimals'))
        }
        const rangeMin = form.rangeMin.trim() === '' ? undefined : Number(form.rangeMin)
        const rangeMax = form.rangeMax.trim() === '' ? undefined : Number(form.rangeMax)
        if (
            props.kind === 'VARIABLE' &&
            ((rangeMin !== undefined && !Number.isFinite(rangeMin)) ||
                (rangeMax !== undefined && !Number.isFinite(rangeMax)) ||
                (rangeMin !== undefined && rangeMax !== undefined && rangeMin > rangeMax))
        ) {
            throw new Error(t('scada.invalidRange'))
        }
        const scaling = [form.scale, form.offset].map((value) => String(value).trim())
        const scaled = scaling.some((value) => value !== '')
        const scalingNumbers = scaling.map((value) => (value === '' ? undefined : Number(value)))
        if (
            props.kind === 'VARIABLE' &&
            scaled &&
            (!['DEVICE', 'API'].includes(form.source) ||
                form.type !== 'number' ||
                scalingNumbers.some((value) => value !== undefined && !Number.isFinite(value)) ||
                scalingNumbers[0] === 0)
        ) {
            throw new Error(t('scada.invalidScaling'))
        }
        const alarmLimits = ['alarmLolo', 'alarmLo', 'alarmHi', 'alarmHihi'].map((key) =>
            String(form[key as keyof typeof form]).trim() === ''
                ? undefined
                : Number(form[key as keyof typeof form])
        )
        if (
            props.kind === 'VARIABLE' &&
            alarmLimits.some((limit) => limit !== undefined && !Number.isFinite(limit))
        ) {
            throw new Error(t('scada.invalidAlarmRange'))
        }
        const [lolo, lo, hi, hihi] = alarmLimits
        const ordered = [lolo, lo, hi, hihi].filter((limit) => limit !== undefined) as number[]
        if (ordered.some((limit, index) => index > 0 && ordered[index - 1] > limit)) {
            throw new Error(t('scada.invalidAlarmOrder'))
        }
        if (
            props.kind === 'VARIABLE' &&
            form.alarmLevel !== '' &&
            !['WARN', 'ALARM', 'CRITICAL'].includes(form.alarmLevel)
        ) {
            throw new Error(t('scada.invalidAlarmLevel'))
        }
        const result = await scadaClient.scadaViews({
            action: 'save-asset',
            resource: draft.value
        })
        if (!result.assets) throw new Error(t('scada.assetUnavailable'))
        assets.value = result.assets
        const saved = assets.value.find(
            (asset) => asset.kind === props.kind && asset.code === form.code.trim()
        )
        if (!saved) throw new Error(t('scada.assetUnavailable'))
        baseline.value = JSON.stringify(form)
        await changes.value?.reload()
        emit('dirty', runtimeDirty.value)
        open(saved.id)
        await router.replace({ query: { ...route.query, asset: saved.id }, hash: route.hash })
    } catch (cause) {
        error.value = String((cause as Error).message ?? cause)
    } finally {
        busy.value = false
        assetSaving.value = false
    }
}

async function remove() {
    if (!selected.value || busy.value) return
    try {
        await ElMessageBox.confirm(t('scada.deleteResourceConfirm'), t('scada.confirmChange'), {
            type: 'warning'
        })
    } catch {
        return
    }
    busy.value = true
    assetSaving.value = true
    error.value = ''
    try {
        const result = await scadaClient.scadaViews({
            action: 'delete-asset',
            id: selected.value.id,
            expectedRevision: selected.value.revision
        })
        assets.value = result.assets ?? []
        editing.value = false
        emit('dirty', runtimeDirty.value)
        const query = { ...route.query }
        delete query.asset
        await router.replace({ query, hash: route.hash })
        open('')
    } catch (cause) {
        error.value = String((cause as Error).message ?? cause)
    } finally {
        busy.value = false
        assetSaving.value = false
    }
}

function tableIssue(issue: VariableTableIssue) {
    const where = issue.line > 0 ? `${t('scada.variableTableRow')} ${issue.line}` : t('scada.variableTable')
    return [where, issue.code, issue.message].filter(Boolean).join(' · ')
}

function tableActionType(action: string) {
    return action === 'CREATE'
        ? 'success'
        : action === 'UPDATE'
            ? 'warning'
            : action === 'UNCHANGED'
                ? 'info'
                : action === 'DELETE'
                    ? 'danger'
                    : 'danger'
}

/** 打开点表：先读取当前租户导出的文本，直接在对话框内编辑。 */
async function openTable() {
    if (busy.value) return
    table.visible = true
    table.plan = undefined
    table.error = ''
    table.busy = true
    try {
        table.text = await assetService.variableTable(props.kind)
    } catch (cause) {
        table.error = String((cause as Error).message ?? cause)
    } finally {
        table.busy = false
    }
}

/** 校验只生成计划，不写入资产；行号与动作用于确认前复核。 */
async function validateTable() {
    if (table.busy) return
    table.busy = true
    table.plan = undefined
    table.error = ''
    try {
        if (!table.text.trim()) throw new Error(t('scada.variableTableEmpty'))
        table.plan = await assetService.planVariableTable(props.kind, {
            text: table.text,
            deleteMissing: table.deleteMissing
        })
    } catch (cause) {
        table.error = String((cause as Error).message ?? cause)
    } finally {
        table.busy = false
    }
}

watch(
    () => table.deleteMissing,
    () => {
        // 删除开关改变计划含义，已算出的计划必须作废后重新校验。
        table.plan = undefined
    }
)

function downloadTable() {
    const blob = new Blob([table.text], { type: 'text/tab-separated-values;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = props.kind === 'VARIABLE' ? 'variables-table.tsv' : 'functions-table.tsv'
    anchor.click()
    URL.revokeObjectURL(url)
}

/** 确认导入：整批提交，服务端再次校验；失败时保留文本与错误，不落库。 */
async function saveTable() {
    const plan = table.plan
    if (table.busy || !plan?.canSave) return
    table.busy = true
    table.error = ''
    try {
        const result = await assetService.saveVariableTable(props.kind, {
            expectedRevision: plan.revision,
            text: table.text,
            deleteMissing: table.deleteMissing
        })
        if (!result.assets.length) throw new Error(t('scada.assetUnavailable'))
        assets.value = result.assets
        await changes.value?.reload()
        table.visible = false
        table.plan = undefined
        ElMessage.success(
            plan.creates + plan.updates + plan.deleted === 0
                ? t('scada.variableTableUnchanged')
                : t('scada.variableTableSaved', { creates: plan.creates, updates: plan.updates }) +
                (plan.deleted ? ' · ' + t('scada.variableTableSummaryExtra', { deleted: plan.deleted }) : '')
        )
        open(typeof route.query.asset === 'string' ? route.query.asset : '')
    } catch (cause) {
        table.error = String((cause as Error).message ?? cause)
    } finally {
        table.busy = false
    }
}

async function poll() {
    if (disposed || props.kind !== 'VARIABLE') return
    try {
        const result = await runtimeService.runtime()
        if (disposed) return
        runtime.value = result
        readings.value = result.values ?? []
        runtimeError.value = result.errors?.join(' · ') ?? ''
    } catch (cause) {
        if (disposed) return
        readings.value = []
        runtimeError.value = String((cause as Error).message ?? cause)
    }
}

// 运行态读数只在变量页轮询；页面隐藏或 KeepAlive 停用时自动停表。
useVisibilityPolling({
    callback: poll,
    intervalMs: 2000,
    enabled: () => props.kind === 'VARIABLE'
})

async function searchDevices(keyword = '') {
    try {
        const result = await runtimeService.devices(keyword)
        if (!disposed) devices.value = result
    } catch (cause) {
        if (!disposed) error.value = String((cause as Error).message ?? cause)
    }
}

watch(
    () => form.deviceId,
    async (id) => {
        const current = ++pointId
        points.value = []
        if (!id) return
        try {
            const properties = await runtimeService.devicePoints(id)
            if (!disposed && current === pointId) points.value = properties
        } catch (cause) {
            if (!disposed && current === pointId) error.value = String((cause as Error).message ?? cause)
        }
    }
)
watch(
    () => form.source,
    (source) => {
        if (source === 'DEVICE') void searchDevices()
    }
)
watch(
    () => route.query.asset,
    (id) => open(typeof id === 'string' ? id : '')
)
onBeforeRouteUpdate(async (to) => {
    if (
        to.query.tool !== route.query.tool ||
        to.query.asset === route.query.asset ||
        !dirty.value
    )
        return true
    if (busy.value) return false
    try {
        await ElMessageBox.confirm(t('scada.discardResource'), t('scada.confirmChange'), {
            type: 'warning'
        })
        return true
    } catch {
        return false
    }
})
void load()
onBeforeUnmount(() => {
    disposed = true
    loadId++
    pointId++
})
</script>

<template>
    <section class="project-resources" :aria-label="t(kind === 'VARIABLE' ? 'scada.variables' : 'scada.functions')"
        :aria-busy="busy">
        <header class="resource-toolbar">
            <h2>{{ t(kind === 'VARIABLE' ? 'scada.variables' : 'scada.functions') }}
                <small>{{ entries.length }}</small>
            </h2>
            <ElButton :disabled="busy" @click="choose('new')">{{ t('scada.newResource') }}</ElButton>
            <ElButton :disabled="busy || dirty" @click="openTable">{{
                t(tableLabels.title)
            }}</ElButton>
            <ElButton :disabled="busy || dirty" @click="openRecycle">{{ t('scada.recycleBin') }}</ElButton>
            <ElButton :disabled="busy" @click="reload">{{ t('scada.reload') }}</ElButton>
            <ElInput v-model="query" class="resource-search" clearable :placeholder="t('scada.searchAssets')"
                :aria-label="t('scada.searchAssets')" />
            <ElSelect v-model="sort" class="resource-sort" :aria-label="t('scada.sortAssets')">
                <ElOption v-for="option in ASSET_SORTS" :key="option" :value="option"
                    :label="t('scada.sortBy' + option.toUpperCase())" />
            </ElSelect>
        </header>
        <ElAlert v-if="error" :title="error" type="error" :closable="false" />
        <ElAlert v-if="runtimeError" :title="runtimeError" type="warning" :closable="false" />
        <VariableRuntimeControls v-if="kind === 'VARIABLE' && initialized && runtime" :state="runtime"
            @dirty="runtimeDirty = $event" @saving="runtimeSaving = $event" :disabled="busy || dirty"
            @updated="updateRuntime" />
        <div class="resource-columns">
            <div class="resource-list">
                <p v-if="filtered" class="resource-hit" role="status">{{
                    t('scada.searchHit', { shown: visibleEntries.length, total: entries.length })
                }}</p>
                <button v-for="asset in visibleEntries" :key="asset.id" type="button"
                    :class="{ selected: selected?.id === asset.id }" :disabled="busy" @click="choose(asset.id)">
                    <strong>{{ asset.name }}</strong><code>{{ asset.code }}</code>
                    <span v-if="kind === 'VARIABLE'" class="resource-value">
                        {{readings.find((v) => v.id === asset.id)?.value ?? '—'}}
                        <ElTag
                            v-if="readings.find((v) => v.id === asset.id)?.alarm && readings.find((v) => v.id === asset.id)?.alarm !== 'NORMAL'"
                            type="danger" size="small">{{ t('scada.alarmBadge') }} {{readings.find((v) => v.id ===
                                asset.id)?.alarm}}</ElTag>
                        <ElTag :type="readings.find((v) => v.id === asset.id)?.quality === 'GOOD' ? 'success' : 'warning'
                            " size="small">
                            {{readings.find((v) => v.id === asset.id)?.quality ?? 'MISSING'}}
                        </ElTag>
                    </span>
                </button>
                <ElEmpty v-if="!visibleEntries.length"
                    :description="t(filtered ? 'scada.noMatchingResources' : 'scada.noResources', { kind: t('scada.assetKind' + kind) })"
                    :image-size="60" />
            </div>
            <ElForm v-if="editing" class="resource-form" label-position="top" @submit.prevent="save">
                <div v-if="selected" class="asset-identity">{{ t('scada.assetId') }} <code>{{ selected.id }}</code> · {{
                    t('scada.assetRevision') }}
                    {{ selected.revision }}</div>
                <!-- 标识由名称派生、落库只读：手输的值会被服务端拒绝改（图片/变量引用按它定位）。 -->
                <ElFormItem :label="t('scada.assetCode')" required>
                    <ElInput :model-value="form.code" readonly :placeholder="t('scada.assetCodeHint')"
                        maxlength="80" :aria-label="t('scada.assetCode')" />
                    <!-- 名称一填就有值，placeholder 就再也看不到了：说明改成常显的小字。 -->
                    <div class="form-hint">{{ t('scada.assetCodeHint') }}</div>
                </ElFormItem>
                <ElFormItem :label="t('scada.assetName')" required>
                    <ElInput v-model="form.name" :disabled="busy" maxlength="80" />
                </ElFormItem>
                <template v-if="kind === 'VARIABLE'">
                    <ElFormItem :label="t('scada.variableType')">
                        <ElSelect v-model="form.type" :disabled="busy">
                            <ElOption v-for="type in ['number', 'string', 'boolean']" :key="type" :value="type"
                                :label="type" />
                        </ElSelect>
                    </ElFormItem>
                    <ElFormItem :label="t('scada.variableSource')">
                        <ElSelect v-model="form.source" :disabled="busy">
                            <ElOption v-for="source in ['INTERNAL', 'DEVICE', 'API', 'EXPRESSION']" :key="source"
                                :value="source" :label="t('scada.source' + source)" />
                        </ElSelect>
                    </ElFormItem>
                    <ElFormItem v-if="form.source === 'INTERNAL'" :label="t('scada.variableValue')">
                        <ElSelect v-if="form.type === 'boolean'" v-model="form.value" :disabled="busy">
                            <ElOption label="true" value="true" />
                            <ElOption label="false" value="false" />
                        </ElSelect>
                        <ElInput v-else v-model="form.value" :disabled="busy"
                            :type="form.type === 'number' ? 'number' : 'text'" />
                    </ElFormItem>
                    <template v-else-if="form.source === 'DEVICE'">
                        <ElFormItem :label="t('scada.bindingDevice')">
                            <ElSelect v-model="form.deviceId" :disabled="busy" filterable remote
                                :remote-method="searchDevices" @change="form.key = ''">
                                <ElOption v-for="device in devices" :key="device.id" :value="String(device.id)"
                                    :label="device.name" />
                            </ElSelect>
                        </ElFormItem>
                        <ElFormItem :label="t('scada.bindingPoint')">
                            <ElSelect v-model="form.key" :disabled="busy || !form.deviceId" filterable>
                                <ElOption v-for="point in points" :key="point.key" :value="point.key"
                                    :label="point.key" />
                            </ElSelect>
                        </ElFormItem>
                        <ElFormItem :label="t('scada.bindingFreshness')">
                            <ElInputNumber v-model="form.maxAgeMillis" :disabled="busy" :min="1000" :max="3600000"
                                :step="1000" />
                        </ElFormItem>
                    </template>
                    <template v-else-if="form.source === 'API'">
                        <ElFormItem :label="t('scada.variableApi')">
                            <ElSelect v-model="form.api" :disabled="busy" filterable>
                                <ElOption v-for="api in apiAssets" :key="api.code" :value="api.code"
                                    :label="`${api.name}（${api.code}）`" />
                            </ElSelect>
                            <span v-if="!apiAssets.length" class="form-hint">{{ t('scada.variableApiEmpty') }}</span>
                        </ElFormItem>
                        <ElFormItem :label="t('scada.variableApiPath')">
                            <ElInput v-model="form.path" :disabled="busy" maxlength="200" />
                        </ElFormItem>
                        <div class="form-hint">{{ t('scada.variableApiPathHint') }}</div>
                        <ElFormItem :label="t('scada.variableApiFreshness')">
                            <ElInputNumber v-model="form.maxAgeMillis" :disabled="busy" :min="1000" :max="3600000"
                                :step="1000" />
                        </ElFormItem>
                    </template>
                    <ElFormItem v-else-if="form.source === 'EXPRESSION'" :label="t('scada.variableExpression')">
                        <ElInput v-model="form.expression" :disabled="busy" type="textarea" :rows="4"
                            placeholder="Scale(temperature) + offset" />
                    </ElFormItem>
                    <ElFormItem :label="t('scada.archiveEnabled')">
                        <ElSwitch v-model="form.historyEnabled" :disabled="busy" />
                        <span class="form-hint">{{ t('scada.archiveHint') }}</span>
                    </ElFormItem>
                    <ElFormItem v-if="form.type === 'number'" :label="t('scada.archiveDeadband')">
                        <ElInput v-model="form.deadband" :disabled="busy || !form.historyEnabled" maxlength="24" />
                        <span class="form-hint">{{ t('scada.archiveDeadbandHint') }}</span>
                    </ElFormItem>
                    <ElFormItem :label="t('scada.archiveInterval')">
                        <ElInput v-model="form.intervalSeconds" :disabled="busy || !form.historyEnabled"
                            maxlength="8" />
                        <span class="form-hint">{{ t('scada.archiveIntervalHint') }}</span>
                    </ElFormItem>
                    <ElFormItem :label="t('scada.archiveRetention')">
                        <ElInput v-model="form.retentionDays" :disabled="busy || !form.historyEnabled" maxlength="8" />
                        <span class="form-hint">{{ t('scada.archiveRetentionHint') }}</span>
                    </ElFormItem>
                    <div class="form-section">{{ t('scada.engineeringTitle') }}</div>
                    <ElFormItem :label="t('scada.engineeringUnit')">
                        <ElInput v-model="form.unit" :disabled="busy" maxlength="24" />
                    </ElFormItem>
                    <ElFormItem :label="t('scada.engineeringDecimals')">
                        <ElInput v-model="form.decimals" :disabled="busy" maxlength="2" />
                    </ElFormItem>
                    <ElFormItem v-if="form.type === 'number'" :label="t('scada.engineeringRange')">
                        <div class="range-row">
                            <ElInput v-model="form.rangeMin" :disabled="busy" maxlength="24" />
                            <span>~</span>
                            <ElInput v-model="form.rangeMax" :disabled="busy" maxlength="24" />
                        </div>
                    </ElFormItem>
                    <ElFormItem v-if="(form.source === 'DEVICE' || form.source === 'API') && form.type === 'number'"
                        :label="t('scada.engineeringScaling')">
                        <div class="range-row">
                            <ElInput v-model="form.scale" :disabled="busy" maxlength="24" />
                            <span>×</span>
                            <ElInput v-model="form.offset" :disabled="busy" maxlength="24" />
                        </div>
                        <span class="form-hint">{{ t('scada.engineeringScalingHint') }}</span>
                    </ElFormItem>
                    <ElFormItem :label="t('scada.engineeringDescription')">
                        <ElInput v-model="form.description" :disabled="busy" maxlength="200" />
                        <span class="form-hint">{{ t('scada.engineeringHint') }}</span>
                    </ElFormItem>
                    <template v-if="form.type === 'number'">
                        <div class="form-section">{{ t('scada.alarmLimits') }}</div>
                        <div class="range-row">
                            <ElInput v-model="form.alarmLolo" :disabled="busy" maxlength="24"
                                :placeholder="t('scada.alarmLolo')" />
                            <ElInput v-model="form.alarmLo" :disabled="busy" maxlength="24"
                                :placeholder="t('scada.alarmLo')" />
                        </div>
                        <div class="range-row">
                            <ElInput v-model="form.alarmHi" :disabled="busy" maxlength="24"
                                :placeholder="t('scada.alarmHi')" />
                            <ElInput v-model="form.alarmHihi" :disabled="busy" maxlength="24"
                                :placeholder="t('scada.alarmHihi')" />
                        </div>
                        <ElFormItem :label="t('scada.alarmThresholdLevel')">
                            <ElSelect v-model="form.alarmLevel" :disabled="busy" clearable>
                                <ElOption v-for="level in ['WARN', 'ALARM', 'CRITICAL']" :key="level" :value="level"
                                    :label="level" />
                            </ElSelect>
                        </ElFormItem>
                        <ElFormItem :label="t('scada.alarmDeadband')">
                            <ElInput v-model="form.alarmDeadband" :disabled="busy" maxlength="24" />
                            <span class="form-hint">{{ t('scada.alarmDeadbandHint') }}</span>
                        </ElFormItem>
                        <span class="form-hint">{{ t('scada.alarmHint') }}</span>
                    </template>
                    <ElAlert v-if="selectedReading" :type="selectedReading.quality === 'GOOD' ? 'success' : 'warning'"
                        :closable="false"
                        :title="String(selectedReading.value ?? '—') + ' · ' + selectedReading.quality"
                        :description="selectedReading.message" />
                </template>
                <template v-else>
                    <ElFormItem :label="t('scada.functionParams')">
                        <ElInput v-model="form.params" :disabled="busy" placeholder="x, gain, offset" />
                    </ElFormItem>
                    <ElFormItem :label="t('scada.functionParamTypes')">
                        <ElInput v-model="form.paramTypes" :disabled="busy" placeholder="x:number, tag:string" />
                        <span class="form-hint">{{ t('scada.functionParamTypesHint') }}</span>
                    </ElFormItem>
                    <ElFormItem :label="t('scada.functionReturns')">
                        <ElSelect v-model="form.returns" :disabled="busy">
                            <ElOption v-for="type in ['number', 'string', 'boolean']" :key="type" :value="type"
                                :label="type" />
                        </ElSelect>
                    </ElFormItem>
                    <ElFormItem :label="t('scada.functionBody')">
                        <ElInput v-model="form.body" :disabled="busy" type="textarea" :rows="12"
                            :placeholder="(form.code || 'Scale') + ' = x * 2'" />
                    </ElFormItem>
                    <p class="resource-hint">{{ t('scada.functionHint') }}</p>
                </template>
                <ResourcePreview :key="selected?.id ?? 'new'" :resource="draft" :disabled="busy" />
                <footer class="resource-actions">
                    <ElButton type="primary" :loading="busy" :disabled="!form.code.trim() || !form.name.trim()"
                        @click="save">{{
                            t('scada.save') }}</ElButton>
                    <ElButton v-if="selected" type="danger" plain :disabled="busy" @click="remove">{{
                        t('scada.deleteResource')
                    }}</ElButton>
                    <span v-if="dirty">{{ t('scada.unsavedDrawing') }}</span>
                </footer>
                <AssetReferences v-if="selected" :assets="assets" :asset-id="selected.id" :disabled="busy" />
                <AssetChanges v-if="selected" ref="changes" :asset-id="selected.id"
                    :current-revision="selected.revision" :disabled="busy" @restore="restoreVersion" />
                <VariableHistory v-if="kind === 'VARIABLE' && selected" :key="selected.id" :asset-id="selected.id"
                    :engineering="selectedEngineering" :alarm="selectedAlarm" />
            </ElForm>
            <ElEmpty v-else :description="t('scada.selectResource')" />
        </div>
        <ElDialog v-model="recycle.visible" :title="t('scada.recycleBin')" width="min(660px, 96vw)"
            :close-on-click-modal="!recycle.saving" :close-on-press-escape="!recycle.saving"
            :show-close="!recycle.saving">
            <ElAlert v-if="recycle.error" :title="recycle.error" type="error" :closable="false" />
            <ElRadioGroup :model-value="recycle.kind" :disabled="recycle.saving" class="resource-recycle-kinds"
                @change="changeRecycleKind">
                <ElRadioButton value="SCREEN">{{ t('scada.assetKindSCREEN') }}</ElRadioButton>
                <ElRadioButton value="VARIABLE">{{ t('scada.assetKindVARIABLE') }}</ElRadioButton>
                <ElRadioButton value="FUNCTION">{{ t('scada.assetKindFUNCTION') }}</ElRadioButton>
            </ElRadioGroup>
            <ElTable v-loading="recycle.loading" :data="recycle.rows" size="small" max-height="420">
                <ElTableColumn prop="name" :label="t('scada.assetName')" min-width="150" />
                <ElTableColumn prop="code" :label="t('scada.assetCode')" min-width="130" />
                <ElTableColumn prop="revision" :label="t('scada.assetRevision')" width="90" />
                <ElTableColumn :label="t('scada.changeRestore')" width="100">
                    <template #default="{ row }">
                        <ElButton link type="primary" :disabled="recycle.saving || recycle.loading"
                            @click="restoreArchived(row)">
                            {{ t('scada.changeRestore') }}
                        </ElButton>
                    </template>
                </ElTableColumn>
            </ElTable>
            <ElPagination v-if="recycle.total > 20" :current-page="recycle.page" :page-size="20" :total="recycle.total"
                layout="prev, pager, next" @current-change="loadRecycle" />
        </ElDialog>
        <ElDialog v-model="table.visible" append-to-body :title="t(tableLabels.title)" width="min(920px, 94vw)"
            :close-on-click-modal="false" :close-on-press-escape="!table.busy" :show-close="!table.busy">
            <ElAlert :title="t(tableLabels.hint)" type="info" :closable="false" />
            <div class="form-hint table-hint">{{ t('scada.variableTableDeleteHint') }}</div>
            <ElAlert v-if="table.error" :title="table.error" type="error" :closable="false" />
            <ElInput v-model="table.text" class="table-input" type="textarea" :rows="12" :disabled="table.busy"
                :aria-label="t(tableLabels.title)" spellcheck="false" />
            <ElCheckbox v-model="table.deleteMissing" :disabled="table.busy" class="table-delete">
                {{ t('scada.variableTableDeleteMissing') }}
            </ElCheckbox>
            <div class="table-actions">
                <ElButton :disabled="table.busy" @click="validateTable">{{
                    t('scada.variableTableValidate')
                }}</ElButton>
                <ElButton :disabled="table.busy || !table.text" @click="downloadTable">{{
                    t('scada.variableTableDownload')
                }}</ElButton>
                <ElButton :disabled="table.busy" @click="openTable">{{
                    t('scada.reloadTable')
                }}</ElButton>
            </div>
            <template v-if="table.plan">
                <ElAlert :title="t('scada.variableTableSummary', {
                    creates: table.plan.creates,
                    updates: table.plan.updates,
                    unchanged: table.plan.unchanged,
                    deleted: table.plan.deleted,
                    invalid: table.plan.invalid
                })
                    " :type="table.plan.canSave ? 'success' : 'warning'" :closable="false" />
                <ElAlert v-if="table.plan.issues.length" :title="t('scada.variableTableIssues')" type="error"
                    :closable="false">
                    <ul class="table-issues">
                        <li v-for="(issue, index) in table.plan.issues.slice(0, 12)" :key="index">{{
                            tableIssue(issue)
                        }}</li>
                    </ul>
                </ElAlert>
                <ElTable :data="table.plan.rows.slice(0, 200)" size="small" max-height="260">
                    <ElTableColumn prop="line" :label="t('scada.variableTableRow')" width="80" />
                    <ElTableColumn prop="code" :label="t('scada.assetCode')" />
                    <ElTableColumn prop="name" :label="t('scada.assetName')" />
                    <ElTableColumn :label="t('scada.variableTableAction')" width="110">
                        <template #default="{ row }">
                            <ElTag :type="tableActionType(row.action)" size="small">{{
                                t('scada.action' + row.action)
                            }}</ElTag>
                        </template>
                    </ElTableColumn>
                </ElTable>
            </template>
            <template #footer>
                <ElButton :disabled="table.busy" @click="table.visible = false">{{
                    t('scada.cancel')
                }}</ElButton>
                <ElButton type="primary" :loading="table.busy" :disabled="!table.plan?.canSave" @click="saveTable">{{
                    t('scada.variableTableSave') }}</ElButton>
            </template>
        </ElDialog>
    </section>
</template>

<style scoped>
/* 变量/函数页：工具行与提示条固定，两个栏各自滚动。
   原来整块 `overflow: auto`，变量一多（或点开「变量点表」提示条变高）时
   工具栏跟着滚出视口 —— 想新建/搜索得先滚回顶部。父级 `.editor-content`
   已经是定高（`flex: 1; min-height: 0`），这里把高度显式摊给内部两栏。 */
.project-resources {
    display: flex;
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
    flex-direction: column;
    overflow: hidden;
    padding: 16px;
}

.resource-toolbar,
.resource-actions {
    display: flex;
    align-items: center;
    gap: 10px;
}

.resource-recycle-kinds {
    margin: 0 0 12px;
}

.resource-toolbar h2 {
    flex: 1;
    margin: 0;
    font-size: 16px;
}

.resource-search {
    width: 220px;
}

.resource-sort {
    width: 120px;
}

.resource-hit {
    margin: 0 0 6px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.resource-toolbar small,
.asset-identity,
.resource-hint {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

/* 两栏吃满剩余高度并各自纵向滚动：左列表翻到第 40 个变量时，
   右边的表单不该跟着一起滚走（正在编辑的字段就在手里）。 */
.resource-columns {
    display: grid;
    grid-template-columns: minmax(180px, 30%) minmax(280px, 1fr);
    gap: 24px;
    flex: 1 1 auto;
    min-height: 0;
    margin-top: 16px;
    overflow: hidden;
}

.resource-list {
    min-height: 0;
    overflow-y: auto;
}

.resource-form {
    min-height: 0;
    overflow-y: auto;
}

.resource-list button {
    width: 100%;
    display: grid;
    gap: 4px;
    padding: 12px;
    margin-bottom: 8px;
    text-align: left;
    border: 1px solid var(--el-border-color);
    border-radius: 6px;
    color: var(--el-text-color-primary);
    background: var(--el-bg-color);
    cursor: pointer;
}

.resource-list button.selected {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
}

.resource-value {
    display: flex;
    justify-content: space-between;
    overflow-wrap: anywhere;
}

.asset-identity {
    margin-bottom: 16px;
    overflow-wrap: anywhere;
}

.resource-form {
    max-width: 760px;
}

.resource-actions {
    margin: 20px 0;
}

.form-section {
    margin: 18px 0 6px;
    font-weight: 600;
    color: var(--el-text-color-primary);
}

.range-row {
    display: flex;
    align-items: center;
    gap: 8px;
}

.form-hint {
    margin-left: 8px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.table-input {
    margin-top: 12px;
    font-family: var(--el-font-family-mono, monospace);
}

.table-delete {
    margin-top: 10px;
}

.table-hint {
    margin: 6px 0 0;
    display: block;
}

.table-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 12px 0;
}

.table-issues {
    margin: 4px 0 0;
    padding-left: 18px;
    overflow-wrap: anywhere;
}

.el-alert {
    margin-top: 12px;
}

@media (max-width: 760px) {
    .resource-columns {
        grid-template-columns: 1fr;
    }

    .resource-list {
        max-height: 200px;
        overflow: auto;
    }
}
</style>

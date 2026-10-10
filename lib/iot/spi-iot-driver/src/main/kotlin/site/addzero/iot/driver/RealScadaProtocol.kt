package site.addzero.iot.driver

/**
 * RealSCADA 逆向契约（白皮书 §5.5.1 / §5.7.2 / §5.7.3）的中性枚举定义。
 *
 * 这里只登记**协议常量**（链路类型、参数类型、遥测数据类型、实时帧号、命令号），
 * 供后端编解码/建点与前端画面共用，避免两端各写一份。取值逐字对齐原软件实测
 * （见 reverse-engineering 工作区 `refs/driver-framework-contract.md` 等）。
 */

/** 链路类型（`iodesc.xml` 的 `LINKTYPE`）。 */
enum class IotLinkType(val code: Int) {
    /** 未指定/特殊。 */
    UNSPECIFIED(0),

    /** 串口（RS232/RS485）。 */
    SERIAL(1),

    /** 以太网（TCP/UDP）。 */
    ETHERNET(2),
    ;

    companion object {
        fun fromCode(code: Int): IotLinkType? = entries.firstOrNull { it.code == code }
    }
}

/**
 * 驱动描述参数/点位的值类型（`iodesc.xml` 的 `TYPE`）。
 * 取自 137 套驱动实测的取值分布。
 */
enum class IotValueType(val code: Int) {
    /** 仅占位/标签，无值。 */
    NONE(-1),

    STRING(0),
    INTEGER(1),

    /** 枚举（配合命名枚举表）。 */
    ENUM(2),

    /** 十六进制/字节序字符串。 */
    HEX(3),
    BOOLEAN(4),
    FLOAT(5),

    /** 浮点百分比（如 OPC 死区）。 */
    FLOAT_PERCENT(7),

    /** 枚举掩码。 */
    ENUM_MASK(8),

    /** 枚举+布尔。 */
    ENUM_BOOL(9),
    ;

    companion object {
        fun fromCode(code: Int): IotValueType? = entries.firstOrNull { it.code == code }
    }
}

/** 遥测数据类型（`iodesc.xml` 的 `DATATYPE`）。 */
enum class IotDataType(val code: Int) {
    BOOL(0),
    INT8(1),
    INT16(2),
    INT32(3),
    INT64(4),
    FLOAT(5),
    STRING(6),
    TIME(7),

    /** 项/对象（OPC/RealDb，可带子项）。 */
    ITEM(8),
    DATETIME(9),
    ;

    companion object {
        fun fromCode(code: Int): IotDataType? = entries.firstOrNull { it.code == code }
    }
}

/** 实时帧类型（Web 发布 WebSocket 文本帧的 `t` 字段）。 */
enum class IotRealtimeFrameType(val code: Int) {
    /** 心跳。 */
    HEARTBEAT(66),

    /** 画面帧。 */
    SCREEN(1),
    ;

    companion object {
        /** 会话结束标记（原实现为裸字符串，非 JSON）。 */
        const val CLOSE_MARKER: String = "@-CLOS-@"

        fun fromCode(code: Int): IotRealtimeFrameType? = entries.firstOrNull { it.code == code }
    }
}

/**
 * 3D 组件命令号（`doCommand` 的 `type`）。
 * 与前端 `features/scada/three/commands.mjs` 的 `COMMAND_TYPES` 必须一致——单一来源在此，
 * 前端由 metadata 生成或按此对齐。
 */
enum class IotScene3dCommand(val code: Int) {
    PLAY_ANIMA(3),
    STOP_ANIMA(4),
    SELECT_COMPONENT(5),
    UNSELECT_COMPONENT(6),
    SET_SCENE(11),
    SET_SCENE_SMOOTH(12),
    SET_SCENE_FIRST(13),
    WALK_PAUSE(14),
    WALK_RESUME(15),
    WALK_STOP(16),
    SET_PANEL(18),
    SET_PANELS(19),
    CHANGE_PANEL_DATA(22),
    SHOW_ALL_PANELS(24),
    HIDE_ALL_PANELS(25),
    SET_VISIBLE(31),
    PLAY_HISTORY(32),
    CHANGE_CONTROL_TYPE(35),
    ALL_ACTIONS(36),
    ALL_INIT(37),
    ;

    companion object {
        fun fromCode(code: Int): IotScene3dCommand? = entries.firstOrNull { it.code == code }
    }
}

/** 3D 控件类型（`changeCtrl` 的取值）。 */
enum class IotScene3dControl(val code: Int) {
    /** 环绕（OrbitControls）。 */
    ORBIT(0),

    /** 第一人称（PointerLock）。 */
    FIRST_PERSON(1),

    /** 复位（只重置相机）。 */
    RESET(2),

    /** 第三人称（角色行走）。 */
    THIRD_PERSON(3),

    /** 循迹巡航。 */
    CRUISE_FOLLOW(4),
    ;

    companion object {
        fun fromCode(code: Int): IotScene3dControl? = entries.firstOrNull { it.code == code }
    }
}

/** 3D 内折线图（ReChart）命令号。 */
enum class IotReChartCommand(val code: Int) {
    SET_LABELS(0),
    SET_SERIES(1),
    SET_DATA(2),
    SET_TITLE(3),
    SET_BG_COLOR(4),
    SET_REALTIME_DATA(5),
    SET_LINE_STYLE(6),
    SET_X_AXIS(7),
    SET_Y_AXIS(8),
    SET_LEGEND(9),
    SET_CHART_TYPE(10),
    SET_HORIZONTAL_BAR(11),
    SET_MULTI_Y(12),
    SET_PLUGINS(13),
    SET_ALL_OPTIONS(14),
    SET_SCALES(15),
    ;

    companion object {
        fun fromCode(code: Int): IotReChartCommand? = entries.firstOrNull { it.code == code }
    }
}

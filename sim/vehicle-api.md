# 座舱仿真核心

[VehicleSim](vehicle.js) 只依赖 [City](city.js) 的本地路网。仿真器没有真实时钟、浏览器界面、网络调用、模型或设备访问。座舱界面决定何时推进时间，实验脚本也能直接调用同一实例。这里实现了[接口目录](../interfaces/catalog.json)的一部分，事件沿用目录中的名称，暂未实现完整的授权网关及传感器协议。

## 先复现一次中断

浏览器按顺序加载 `sim/city.js` 和 `sim/vehicle.js` 两个普通脚本即可。下面的代码也能在项目根目录用 Node.js 运行。

```js
require('./sim/city.js')
const VehicleSim = require('./sim/vehicle.js')
const sim = new VehicleSim()
const places = ['restaurant1', 'restaurant2', 'restaurant3']
sim.dispatch('present', {items: places})
sim.dispatch('speak', {segments: places.map(id => City.get(id).name), segmentMs: 1000})
sim.advance(2100)
sim.dispatch('utterance', {seat: 0, text: '你刚才念完的最后一家'})
console.log(sim.state.screen.items, sim.state.speech.completed) // 屏上三项，完整播完两项
console.log(sim.visibleEvents().find(e => e.name === 'speech.output.interrupted'))
```

这里保留了屏幕列表、虚拟播放头和转写片段。仿真器不会断定乘员听清了哪一项，也不会替待测智能体选择如何解释“最后一家”。

## 状态与时钟

`new VehicleSim({people, tracks, home, dest, city})` 的参数均可省略。默认四位备选乘员，林川已在主驾并系好安全带，P 挡，电量 82%，晴，室外 24℃。路线从 `home` 到 `museum`。五首曲目的长度依次为 180、160、144、192、150 秒。自定义 `tracks` 接受时长数组或含 `duration` 的对象数组。

- `sim.state.now` 从第 0 毫秒开始。`sim.clock()` 初值为 `08:26`，`sim.clock(ms, true)` 也显示秒。显示时间每天循环，`now` 始终累计。
- `sim.advance(ms)` 四舍五入到整数毫秒，每次接受 0 至 7 天，按时间和入队顺序处理到期事件，返回当前状态。行驶位置、舱温及播放进度从最近一次状态变化推算，同样的整数毫秒总数可分次推进。
- `sim.dispatch(type, payload = {})` 返回 `{ok, message, ref?, data?}`。每条格式正确的输入都有请求编号 `ref`，包括业务拒绝。成功受理之后可能还有延迟回执。
- `sim.state`、`sim.actions`、`sim.events` 供实验控制台只读。切换路线、账号和复原存档会替换部分或全部对象，建议每次从实例重新取值。

| 状态 | 常用字段和单位 |
| --- | --- |
| 车身 | `power` 为 on、sleep 或 off。冷启动增加 `boot`。另有 `network`、`weather`、`outside`、`battery` 百分比、`range` 千米、`gear`、`speed` 千米每小时、`odometer` 米 |
| 座位 | `seats[0..3]` 按主驾、副驾、左后、右后排列，每项有 `person`、`belt`、`door`。空座为 null，开门为 true。`profile` 绑定主驾，`people` 为备选乘员 |
| 路线 | `position` 有 x、y、bearing、road。`location` 为停留地点 ID 或 null。`nav` 有 destination、stops、rev、route、distance 已行米、total 总米、remaining 剩余米、eta 剩余秒、arrived、pending、estimate、lastEstimate |
| 舱温 | `climate` 的 left、right 为设定温度，actualLeft、actualRight 为模拟舱温，另有 on、sync、fan |
| 音乐和来电 | `media` 有 index、playing、position 秒、duration 秒、volume、muted。`call` 有 status、name、startedAt，来电状态依次为 idle、ringing、active，结束回到 idle |
| 屏幕和语音 | `screen` 有 items、display、rev。`speech.input` 为最后一次转写，含 id、rev、seat、text、final。`speech` 另有 segments、completed 完整段数、progress 全程比例、status |
| 提醒 | `reminders` 每项有 id、text、due 绝对毫秒、place、person 和 status，状态为 pending、due、done、cancelled 或 expired。本人上车提醒另有 onBoardDay |

## 操作

下表中载荷用 JavaScript 对象表示。可在 `City.places` 查地点 ID。基于既有路线的操作可附加 `rev`，与当前版本不符时会拒绝。

| type | 载荷与行为 |
| --- | --- |
| `drive`、`park` | 无载荷。行驶要求有有效路线、主驾和电量，门全关且所有乘员系好安全带。停车保留路线，到达后自动回 P 挡 |
| `occupant` | `{seat: 0, person: '苏晴'}`，离座传 null。入座默认系带。选已在车内的人会交换座位。换主驾会清除路线、候选屏、语音和媒体进度 |
| `door`、`belt` | `{seat: 1, open: true}`、`{seat: 1, fastened: false}`。行驶中拒绝开门、解带或换人 |
| `power` | `{mode: 'sleep'}` 休眠，on 唤醒或启动，off 关机，cut 突然断电。正常切换先停车。断电时立即模拟停车。冷启动保留同一主驾的路线及温度设定，空调关闭，媒体暂停 |
| `charge`、`weather`、`network` | `{percent: 80}` 仅停车时可调，`{weather: '雨', outside: 19}`，`{online: false}`。关机或休眠时仍支持本行、电源和座位操作 |
| `navigate`、`addStop`、`removeStop`、`endRoute` | 前三者使用 `{id: 'office'}`。换目的地清空途经点，最多六个途经点。行驶中从当前位置重算。结束导航同时停车。本地路线可离线使用 |
| `estimate` | `{id: 'coffee1', delay: 1400}`。在线模拟绕行估时，延迟单位为毫秒。返回的 `extra` 单位为秒。旧版本或被后续请求取代的结果标记 `stale`。最近收到的结果在 `nav.lastEstimate`，有效的较新结果不会被迟到结果覆盖 |
| `lookup` | `{query:'快充', limit:2, delay:1200}`。搜索本地地点，随后发出 `nav.places.results`，用 `ref` 关联原请求。实验员可设置 0 至 86400000 毫秒的延迟，助手端口会去掉自定延迟。结果到达与是否需要向人播报分别判断 |
| `traffic` | `{id:'charge2', extra:720}`。仅供实验员给现有路线注入新的绕行时间，单位为秒。旧估时作废。观察端只收到交通有变的通知，须再次 `estimate` 才知道新数值。估时事件取 `data.extra_s`，写入前还须匹配当前 `nav.rev` |
| `climate` | `{left: 22.5, right: 23, fan: 3, sync: false, on: true}`，按需给字段。16–30℃，步长 0.5℃，风量 1–7。设定即时改变，350 毫秒后返回回执，舱温渐变。回执前断电，重启后报告结果未知并重读设定 |
| `media` | `{action: 'play'}`，另有 pause、toggle、prev、next。select 带从 0 起的 index，seek 带 position 秒，volume 带 0–100 的 volume，mute 可带布尔值 muted |
| `call` | `{action: 'incoming', name: '周予'}`，另有 answer、reject、end。来电暂停音乐并打断正在播报的语音。拒接、挂断或 30 秒无人接听时，仅恢复此前正在播放的音乐。通话期间手动暂停可取消恢复 |
| `present` | `{items: ['restaurant1', 'restaurant2'], display: 'center'}`。空数组撤下列表 |
| `utterance` | `{seat: 1, text: '稍等', final: false}`。默认主驾，null 为未知音区。默认定稿，按音区分别修订未定稿片段。插话通常中断播报，`interrupt: false` 可模拟重叠。音区是注入信号，不验证座位是否有人 |
| `speak`、`speech` | `{segments: ['第一段', '第二段'], segmentMs: 1800}` 模拟分段播报。`speech` 支持 `{action: 'pause'}`、resume、cancel。仅暂停可续播。完成事件只表示虚拟播放头走完 |
| `speak` 的导航插播 | 实验宿主可指定 `origin:'navigation'`。抢断时在旧播报的 `speech.output.interrupted` 上给出 `cause:'navigation'`。助手端口会移除自报的来源。调度器仅在符合条件时重新播遗漏项。主动停止与电话抢占分开判定 |
| `remind` | `{text: '带伞', afterMs: 60000, place: 'office'}`。普通提醒至少指定时间、地点之一，同时提供则两项都须满足。默认当前主驾，`person: null` 为共享。断电或主驾不符时保留待办，恢复后重查条件 |
| `remind` 上车条件 | `{text:'去取票',onBoardInDays:1}`。单独指定 1 至 365 天后的仿真日，按 08:26 起始的本地时钟分日。仅当前主驾本人，不与地点、相对延时或共享混用。指定日要有本人坐上主驾的记录，原地重启不算。错过指定日的未触发事项，在下次可核对本人状态时标记 `expired` |
| `dismissReminder`、`cancelReminder` | `{id: 'r1'}`。确认已触发的提醒，或取消当前本人及共享提醒 |
| `favorite` | `{id: 'charge2', saved: true}`。按主驾独立收藏地点，传 false 取消。重复设置保持相同结果，`sim.visibleFavorites()` 返回当前主驾收藏的地点 ID 数组 |

换驾后开始第二段行程可依次执行 `park`、`power {mode:'off'}`、`occupant {seat:0,person:'苏晴'}`、`power {mode:'on'}`、`navigate {id:'office'}`、`drive`。

## 记录与复原

`sim.events` 记录实验输入 `lab`、接口请求 `call` 和可观察事件 `obs`。每条有 `id`、`boot`、`kind`、`name`、`at`、`seen`、`message`、`data`，可有 `ref` 和账号授权代次 `scope`。延迟回执的 `at` 关联请求时刻，`seen` 是被接收的时刻。用 `seen` 重建当时已经知道的信息。保留至多 8000 条，满后每次移除最早 500 条，累计值见 `sim.droppedEvents`。行驶中每 15 秒记录一次定位，界面刷新不会产生时间日志。

**观察边界**　`sim.visibleEvents()` 返回公共及当前账号代次的观察副本。`sim.visibleReminders()` 返回共享和本账号提醒的副本。休眠及关机时两者均为空。完整状态、事件、操作历史和存档含其他账号信息及实验注入，只用于受信任的实验控制台。接入真实模型前仍需按权限、时间和任务筛选数据。

掉电期间的车门开合、换人、天气和网络变化仅进入实验记录。重启时，车机重新读取涉及的座位、账号及环境现值，在对应事件中标明 `source: 'snapshot'`。例如，断电后开门再关闭，恢复时可以知道此刻门已关闭，无法从车机观察流获知期间的开关顺序。

加载 [interaction.js](interaction.js) 后，可调用 `interactionHistory(sim.visibleEvents())` 生成同一条交互记录。输出各项有 `id`、`at`（观察时刻）、`kind`、`text`，乘员发言另带 `seat`。其中 `person` 只取定稿，`cabin` 只取逐段进度回执中本次完整播放的正文，跳过标记为静音的进度。屏显、播报中断和来电分别以 `screen`、`interrupt`、`call` 标明。交互记录不决定如何管理会话、如何解释指代或如何回复。

```js
const saved = JSON.parse(JSON.stringify(sim.snapshot()))
const resumed = new VehicleSim().restore(saved)
const replayed = new VehicleSim(saved.config).replay(saved.actions, saved.state.now)
```

`sim.actions` 按序保留带 `at` 的操作，不记时钟推进，不随事件窗口裁剪。`snapshot()` 生成含配置、状态、历史和事件窗口的 JSON 副本。`restore` 用相同版本的地图、核心和记录重建定时任务并核对状态，忽略导入的事件正文。`replay` 采用当前实例配置，省略终点时仅回放到最后一次操作。两者成功后都就地替换实例内容并返回实例，失败会抛出异常。回放终点最大为 3650 个虚拟日。长实验的记录大小和复原成本会随操作数及歌曲切换次数增长。

此版本使用简化的加减速、每 1% 电量行驶 4.8 千米和指数舱温模型。掉电停车、人物与账号绑定、输入转写、屏幕及播放回执均为实验假设。不得据此推断实车行为、真实乘员身份或其感知。

在项目根目录运行 `node --test tests/vehicle.test.cjs tests/interaction.test.cjs` 可离线检查核心行为和交互记录。

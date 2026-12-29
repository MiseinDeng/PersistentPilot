# 澜江市离线导航

澜江市是虚构城市，含 25 个地点和 8 座跨江桥。路网、地名和图标都随代码加载，断网时也能运行。浏览器按顺序加载 `city.js`、`map.js`，从本地直接打开页面即可。算法测试用 `node --test tests/city.test.cjs`。

## 计算路线

```js
const City = require('./sim/city.js')
const plan = City.route(City.HOME, City.DEFAULT_DEST, ['charge2'])
const position = City.at(plan, 800)
const guidance = City.nextTurn(plan, 800)
const replacement = City.route(position, 'station', ['coffee1'])
```

- `City.places` 是地点列表。每个地点含 `id`、`name`、`category`、`address`、`icon`、`x` 和 `y`。可用 `City.get(id)` 查单个地点，或用 `City.search('快充 滨江')` 搜索同时匹配的关键词。
- `City.route(from, destId, via)` 按给定顺序依次到达途经点和终点。起点可传地点 ID 或 `{x, y}`。途中改道直接传入当前位置。坐标的正 X 向东，正 Y 向南，每单位对应 `City.metresPerUnit` 米。
- 结果可用 JSON 保存。总里程为 `distanceM` 米，预计行驶时间为 `durationS` 秒。`points`、`turns`、`stops` 中的 `m` 均为从起点算起的累计米数。`stops` 包含终点，`via` 只含途经点。同地出发且没有途经点时返回零距离路线。
- `City.at(plan, metres)` 返回 `{x, y, bearing, road}`。方位角以正北为 0 度、顺时针增大。`City.nextTurn(plan, metres)` 返回剩余米数 `distanceM`、道路或终点名称 `road` 和 `direction`，取值为 `left`、`right`、`straight` 或 `arrive`。

每一段按道路长度和设定车速求最短用时。车速、道路通行方向和转弯均已简化，路口等待、实时拥堵和停站时间不计入估时。车辆仿真独立控制实际行驶进度。坐标输入按最近道路接入，适合由 `City.at` 生成的车位。

## 显示地图

```js
const map = new CockpitMap(canvas, {
  onPlace: place => inspectPlace(place.id),
  onViewChange: view => setFollowIndicator(view.following)
})
map.update({route: plan, position, progressM: 800, selectedId: null})
```

地图支持鼠标拖动、滚轮缩放和双指缩放。`zoomBy(1)` 放大一级，`zoomBy(-1)` 缩小一级。`focusOn(id)` 查看地点且保持原路线，`recenter()` 恢复跟随并展示剩余路线。结束导航时传入 `map.update({route: null, position})`。容器改变大小时自动重绘，也可调用 `resize()`。销毁画布前调用 `destroy()`。

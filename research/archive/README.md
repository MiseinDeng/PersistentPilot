# 逐次调用档案

这里可以查到一次调用真正收到的材料、公开回答和模拟工具回执。27 组一共 **11,625 次已完成模型调用、7,761 次工具调用**。其中 11,331 条保留角色指令、提示正文和工具定义。其余 294 条只能核对提示正文及留存的输出。可辨认出 10,698 个不同的匿名线程，另有 8 次调用缺少线程字段。

这些记录来自项目的合成对话实验，使用 `gpt-6-luna` low。有些是交接写手，有些是前台，有些来自同一个连续线程。许多对照重用相同故事、第一次回答或车况。**不能把调用数当成独立样本数。** 专题还会重复引用这里的记录。不要把各专题标注的回合数和本表相加。

## 跟着一条误操作往回看

```sh
node research/archive/read.cjs --show native f-006
node research/archive/read.cjs --show repack f-006
node research/continuity/replay.cjs --case repack f-006
```

主驾要等文件全部拷完才关音乐。两条答复都提到等，只有一次当场关闭了音乐。前两条命令列出保存的记录。第三条从前面的操作开始重建两支的初始状态，重新执行当时提出的工具请求。可以比较 `request.prompt`、`calls` 和 `after`。原生续轮的单次请求不会重发整个旧线程。

## 查找和导出

在仓库根目录使用 Node.js 24。无需解压文件、登录账号或提供模型。每次只读取指定批次。关键词匹配字段中的字面串。

```sh
node research/archive/read.cjs --list
node research/archive/read.cjs --list native
node research/archive/read.cjs --find updates "钥匙听风声"
node research/archive/read.cjs --show updates e7-u-h-w0
node research/archive/read.cjs --verify
node research/archive/read.cjs --export native
```

最后一条把一组记录以 UTF-8 JSON Lines 写到标准输出。也可在 Node 中使用 `require('./research/archive/read.cjs').group('native')`。Python 只要标准库即可读取[压缩记录](records/)。

```python
import gzip, json
with gzip.open('research/archive/records/native.jsonl.gz', 'rt', encoding='utf-8') as rows:
    for line in rows:
        item = json.loads(line)
        if item['key'] == 'f-006':
            print(item['request']['prompt'], item['answer']['text'], item['calls'])
```

## 各组查什么

表内数字只数实际完成的调用。带链接的入口另有复算程序，覆盖范围以对应说明为准。其余条目作为逐次材料开放，支持内容和结构校验，未在本版独立重做历史判分。

| 键 | 数量 | 用途 |
| --- | ---: | --- |
| [drive](../continuity/README.md) | 268 | 两路各连续 120 轮，每次重新组织前台输入。另含整理调用。与 wide 组共同用于[七成准备对照](../buffer/README.md)。 |
| [native](../continuity/README.md) | 243 | 沿用原线程，或在重启和采用交接时重开。 |
| [repack](../continuity/README.md) | 231 | 在原生续轮的同一个现场重答一次，后果不注入下一题。 |
| [wide](../continuity/README.md) | 251 | 增大前台原话窗口，材料一致的分支共享一次模型输出。 |
| [boundary](../continuity/README.md) | 390 | 分开改变“车辆重启”和“采用交接”能否导致线程更替。 |
| [fork](../continuity/README.md) | 280 | 换一份故事澄清工具语义，并从已有错误处开始分岔。 |
| [updates](../rewrite/README.md) | 1,209 | 六种整理方式，改动两项中的一项。看是否保留错项、照搬错误或提前执行。 |
| daily | 270 | 非标准说法中，旧理解、来源和完整原话对改口及闲聊的影响。 |
| shelf | 24 | 固定过去和第一包，只改变还能查到的旧材料。 |
| exposure | 160 | 同时给或分别给最初委托和后来变更，观察已撤销动作是否重现。 |
| [correction](../correction/README.md) | 108 | 接 drive 的 P 路。采音笔腕带的一次纠正。今天应听哪版，与当时助手究竟说过什么分开问。 |
| [awareness](../awareness/README.md) | 80 | 不给前台工具时，准备好的一页材料能帮它想起多远。 |
| style | 2,263 | 接话时机、角色格式、前值、工具调用位置和缺失证据，含方法探针。 |
| rounds | 488 | 换窗后递归重写、未完请求单列、原话重建与缓冲期。 |
| [pending](../pending/README.md) | 741 | 改口和取消。比较短提示、查档、关联查找和写入前复核。 |
| ordinary | 20 | 同一张长凳的照片，要不要补拍。观察换窗后理由能否跟着留下。 |
| [later](../posterior/README.md) | 682 | 新线索改变了旧话的重要性。把选材、交付和使用分开追。 |
| [exchange](../judgement/README.md) | 1,918 | 停车闲聊、自然接话和补充依据。含 72 个重评答复、[204 次前缀试验](../prefix/README.md)和[评分对照](../rubric/README.md)的 216 次答复。后者取自本组内的 daily 子目录，和上表的独立 daily 组不同。 |
| long | 37 | 一次 168 轮相册场景，后段改口与缓冲期。24 条只有提示正文。 |
| [finite](../windows/README.md) | 1,692 | 有界交接与逐窗选句。专题复算其中 1,072 次调用。 |
| foundation | 72 | 早期两种角色的材料分工。 |
| sequence | 24 | 改变顺序，复查延续线程与复发材料的差异。 |
| review | 64 | 允许助手自行回看，观察它搜了什么、改没改判断。 |
| scheduling | 44 | 提前整理、追加和无关事件下的维护时机。 |
| reused | 32 | 沿用线程和复制文字的早期对照。 |
| multi | 26 | 跨行程的会面地点、时间与选择理由。 |
| arrival | 8 | 取消一个到站提醒，检查另一个是否仍在。线程编号缺失。 |

## 记录怎样读

- `key` 在组内唯一。子实验也保留在键内，比如 `bench/a-archive`。记录在文件中的顺序便于查找，不能用来推断执行时间。`session` 与 `turn` 是匿名等价编号。不同组的相同键不代表同一次调用。
- `request` 保存试验向模型适配器传的内容。原有续轮关系由 `session`、`connection` 或 `continued` 表示。没有宿主的隐藏提示和服务端缓存。`promptOnly` 标记指令或工具定义不完整的旧条目。后七组均有此标记。
- `answer.text` 为最终公开文字，`answer.usage` 为当时上报的输入、输出和缓存 token 数。缺数据用 `null`。不能由此反算费用或真实车端时延。
- `calls` 逐一记录工具名、参数与回执。早期适配器可能用 `contentItems` 包裹回执。`before` 与 `after` 是有保存时的模拟状态，`info` 为题号、分组或可见范围等实验元数据。某些标签仅用于离线评估。**不要把整条记录直接喂给待测模型。**
- [清单](manifest.json)记录每组解压后字节数、SHA-256 与计数。读取器核对内容摘要，`--verify` 再核对记录唯一性、可见的连续关系、工具声明与数量。这只证明文件与公开快照相符。要判断操作是否正确，请用对应的[专题重放](../README.md)。

公开档案没有附带真实服务线程号、登录信息、宿主事件流、原始试驾数据库或失败请求的运行日志。旧试验有些阶段只保存成功返回，不能用这里的样本估计网络失败率。浏览、分析或修改时请继续使用虚构材料。

`request` 中的项目提示和合成经历可供复查，`answer` 及相应工具请求含模型生成内容。记录没有逐句人工审定，可能出现虚构、错误或相似输出。复用范围见[材料来源与许可](../../THIRD_PARTY.md)。

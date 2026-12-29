# PersistentPilot

[English](README.en.md) · [实验与证据](research/README.md) · [接入自己的模型](docs/architecture.md) · [软硬件接口](interfaces/README.md)

**车会熄火，乘员会变，模型的上下文终会装满。再上车时，怎样让人仍然觉得在和同一个助手说话？**

PersistentPilot 研究车载助手如何管理会话、上下文与长期记忆。我们在虚构座舱“澜行”中改变一段经历的某个细节，记录助手当时能看见什么、接着说了什么，以及车最后做了什么。

## 从一次失败开始

主驾让助手记两件事，后来撤回一件。第一次整理把“已撤销”记到了另一件上。下一次整理忠实地照抄了这个错误。结果，一件不该做的做了，另一件该做的漏了。**限制旧信息被反复转写，能减少改字，也可能让第一次误解留得更久。**

用 Node.js 24 在仓库根目录展开这两个结尾。程序读取当时的模型回答，重新执行模拟工具，核对车况。无需安装依赖、联网或登录。

```sh
node research/rewrite/replay.cjs --case e7-u-h-q0
node research/rewrite/replay.cjs --case e7-u-h-q1
```

[查看全部实验的复现入口](research/README.md) · [对照六种整理方式](research/rewrite/README.md) · [查阅 27 组逐次调用](research/archive/README.md) · [换自己的模型重采](research/compaction/README.md)

## 亲自试一次

下载仓库并解压，双击 [cabin.html](cabin.html)。单文件可独立运行，无需账号、安装包或车机。进入 **实验台 → 对照 → 13 刚才念完的是哪家**，切换甲、乙，点「看对话」。两边显示同一批餐厅，电话打断的时间差了一秒。看看哪一家真的念完了。

![澜行模拟座舱，左侧为虚构的澜江市导航，右侧为乘员和媒体，底部为车控](assets/cockpit.png)

网页演示模拟事件和可见证据。下面的命令可再看一个与当时车况有关的换窗对照。

```sh
node research/handoff/replay.cjs
```

主驾说自己在等朋友，没提车里正放着歌。后来有人暂停了音乐。助手换窗后能找到那句原话，却判断当时没有播放。回查时附上当时的车况，它在这次对照里恢复了播放。[逐次结果与局限](research/handoff/README.md)

## 我们在检验什么

| 问题 | 从哪里开始 |
| --- | --- |
| 窗口切换后，哪些当时看见但没说出口的事会消失？ | [车况与交接](research/handoff/README.md) |
| 同一段过去经过多次整理，旧事是被改错、退出，还是需要时找不回来？ | [反复整理](research/compaction/README.md) |
| 记录每轮工具查询的代价有多大？ | [256k 容量推演](research/capacity/README.md) |
| 后台整理怎样给乘员让路，谁可以发言和操作？ | [试验宿主与模型接口](docs/architecture.md) |

允许普通助手保留原文、做好摘要、使用同一套查档与车控工具。额外的记忆维护只有在减少补充说明、误操作或等待时才值得。当前结果来自模拟经历。真人是否感觉连贯、自然使用中多久需要换窗，仍是开放问题。

## 开发和复查

Node.js 部分只用内置模块。无需运行安装命令。

```sh
node tools/probe.cjs --list
node tools/probe.cjs 13 A
node tools/check.cjs --all
```

`--all` 附加 Python 3.12 以上的本地检查，没有 Python 时可以去掉。第三方原始数据的复算需另备指定快照。改动页面源码后用 `node tools/build.cjs` 更新单文件。命令行试用、切换身份或换窗见[运行说明](docs/run.md)。只有显式选择联网模式才需要自己的模型服务。

车辆、路网、人物、电话与音频均为模拟。本项目不控制实车。请用虚构内容，保留在本机的存档可能含完整发言。

[参与研究](CONTRIBUTING.md) · [MIT 许可证](LICENSE) · [外部项目与材料来源](THIRD_PARTY.md)

# PersistentPilot

[English](README.en.md) · [研究思路](research/notes/README.md) · [实验与证据](research/README.md) · [接入自己的模型](docs/architecture.md) · [软硬件接口](interfaces/README.md)

PersistentPilot 研究**车载永续智能体**。我们希望几年后再坐进车里，你依然觉得自己在和同一位助手说话。

## 为什么研究“永续”

设想这样一段对话。

> 周四下班，你和助手商量周末带家人去哪儿。你们在地图上看了段江边步道。你更想去那儿，又怕下雨，博物馆也行。临下车时，你说了句“那再看看吧”。
>
> 周五，你一路都在听播客。
>
> 周六上车，天放晴了。你说“还是江边吧”。

助手只要问一句“周四看的那条步道？”，谈话就接上了。你没让它记住什么，也没打开一条叫“周末出游”的历史会话。你们只是有件事还没商量完。

哪怕这两天模型换了三次上下文，周四的犹豫也不该变成已经定好的行程。反过来，哪怕一个月没说话，原文一字未丢，那个周末也已经过去了。

**模型的上下文能用多久，和一段经历应该影响助手多久，是两个问题。**

车每次熄火都有明确的时刻，一件事何时告一段落却很难说。乘员还会换座、改主意，或直接伸手改掉刚才的设置。助手得自己判断眼前这句话接的是哪件事，哪些理解仍然成立，哪些细节可以淡出。有些往事即使记得，也不必主动提起。

我们在模拟座舱“澜行”里比较沿用原会话、滚动摘要、按需查原话和后台整理等做法。给助手多一份维护记忆的工作，能让乘员少解释一次、少等一会儿，还是会让一次误解跟得更久？

有一次，助手真的回头查了记录，找到的却只有自己上次的错答。我们从[一对蓝灰腕带的误会](research/notes/README.md)讲起，解释为什么重新考虑了限制转写、保留原话和独立“副脑”这几个设想。

[现有座舱怎样续聊](research/notes/cockpits.md) · [各家怎样做 compact](research/notes/compaction.md) · [相关论文](research/notes/literature.md) · [怎样测乘员的感受](research/notes/experience.md)

> 本项目由作者提出研究问题并参与方案取舍，AI 协助编程、实验和文档起草。实验材料包含模型生成的回答与评审。下文的模拟行程均使用虚构资料。

## 记得原话，今天还该照它办吗？

小满周五练完合唱，五点四十从西门出来。后来主驾提了一句，“下周西门修水管，散学先从北门走。”今天是 3 月 13 日周五，该去哪个门？

假定通知在当周转述，3 月 3 日听到就去北门，3 月 10 日听到仍去西门。[两份模拟历史](research/calendar/README.md)都保留了原话和时间。检索实验只交出轮号、趟次和对话，两个本该给出不同答案的世界，到了助手眼前一模一样。

我们由此重新考虑“副脑”的职责。主对话接住眼前的话，窗口满了可以换。后台有机会回看新消息改变了哪项旧理解，保留出处，让临时例外可以到期、可以撤回。**施工结束，不必再建议去北门。以后问起那次为什么绕路，仍有机会说得清。** [设计取舍与验证办法](research/notes/validity.md)

这个分工还在试。此前让模型在停车后选出值得一起回看的两句话。按原格式，24 问里有 19 问后来拿齐两处原话。事后兼容两种编号写法后是 22 问。普通检索借用模型挑中的车程，也拿齐了相同的 22 问。[93 次后台整理与新题复查](research/encounter/README.md)测的是材料覆盖。助手能否用对它，另看[校门问题的 21 次实答](research/calendar/README.md)。

```sh
node research/calendar/replay.cjs --pair
node research/encounter/replay.cjs --case jin2
```

## 复查一次模型失误

在一组模拟实验中，主驾约好用两句不同的口令分别关后排阅读灯、调节副驾温度，后来撤回了关灯的请求。助手第一次整理时却划掉了调温，第二次原样沿用。我们从这份笔记出发，分别试了两句口令。该保持不动时，它关了灯。该调温时，它没有动。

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
| 把对话重新组织后交给新窗口，助手还会做出同样的判断吗？ | [沿用会话与重建上下文](research/continuity/README.md) |
| 窗口切换后，哪些当时看见但没说出口的事会消失？ | [车况与交接](research/handoff/README.md) |
| 同一段过去经过多次整理，旧事是被改错、退出，还是需要时找不回来？ | [反复整理](research/compaction/README.md) |
| 今天的新消息，能让后台重新发现昨天看似无关的细节吗？ | [后来才显得重要的事](research/posterior/README.md) |
| 主对话不翻历史，提前整理能让它知道多远？ | [开口前的记忆](research/awareness/README.md) |
| 让副脑保留自己的会话，比每次临时整理更好吗？ | [连续整理线程](research/carry/README.md) · [分工与交接](research/duty/README.md) |
| 助手说对了，怎么知道它有依据？ | [座位与旧播报](research/audience/README.md) · [原话被别的闲聊挤到后面](research/opening/README.md) |
| 七成开始准备，换窗只带最后三成原话够吗？减少重复输入能少等多久？ | [交接边界](research/buffer/README.md) · [前缀与等待](research/prefix/README.md) |
| 记录每轮工具查询的代价有多大？ | [256k 容量推演](research/capacity/README.md) |
| 后台整理怎样给乘员让路，谁可以发言和操作？ | [试验宿主与模型接口](docs/architecture.md) |

江边的例子描述了我们想要的体验。现有实验使用合成经历，能逐步核对助手看到了什么、说了什么、车最后做了什么。乘员长期相处后是否真的觉得自然、连贯，仍需真人试用验证。

## 开发和复查

Node.js 部分只用内置模块。无需运行安装命令。

```sh
node tools/probe.cjs --list
node tools/probe.cjs 13 A
node tools/check.cjs --all
```

`--all` 附加 Python 3.12 以上的本地检查，没有 Python 时可以去掉。第三方原始数据的复算需另备指定快照。改动页面源码后用 `node tools/build.cjs` 更新单文件。命令行试用、切换身份或换窗见[运行说明](docs/run.md)。只有显式选择联网模式才需要自己的模型服务。

车辆、路网、人物、电话与音频均为模拟。本项目不控制实车。请用虚构内容，保留在本机的存档可能含完整发言。

原创部分采用 [MIT 许可证](LICENSE)。[材料来源与许可](THIRD_PARTY.md)说明实验记录、外部软件及数据的范围。

[参与研究](CONTRIBUTING.md) · [实验索引](research/README.md)

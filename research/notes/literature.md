# 哪些问题已经有人研究过

最初我们猜测，助手跨很多次交谈地存在，可能很少有人从这个角度研究。拆开以后，身份延续、记忆更新、后台计算、摘要、工具执行和个性化分寸都有可借用的工作。**我们的研究价值取决于能否把这些环节放回同一趟又一趟用车，查清哪一步真正改变了乘员的经历。**

这是截至 2026 年 12 月 29 日的选读笔记。链接指向作者论文、会议页面或原始材料。arXiv 链接按所读稿件看待。表中右列是我们据此提出的车内问题。不同任务的成绩不能直接移作车内效果。

## 先看人在车里做了什么

| 可以借鉴的做法 | 在这里怎样用 |
| --- | --- |
| [CarMem，COLING Industry 2025](https://aclanthology.org/2025.coling-industry.29/)在预设类别内抽取、存储和使用车内偏好，配套多轮多会话合成数据。 | 对稳定偏好先试简单分类。对尚未拿定的主意、一次例外和无法预先命名的小事，另问类别之外还能否接上。[记忆边界](continuity.md) |
| [VehicleMemBench](https://arxiv.org/html/2603.23840v1)把多人偏好变化和工具操作放进可执行的车载环境，比较执行后的状态与目标。 | 我们另看第一笔写入、撤销后是否仍操作、乘员实际听到了什么。[终态和过程](../continuity/README.md) · [原文长度估算](../capacity/README.md) |
| [Jenness 等，NHTSA 车内语音研究](https://www.nhtsa.gov/sites/nhtsa.gov/files/documents/8122314-in-vehvoicecntrlitrfaceperformeval.pdf#page=24)按人完成一项车内语音任务的全过程观察交互与结果。[Reineke 与 Helmer](https://journals.sagepub.com/doi/10.1177/17504813241271494)分析助手出错后人怎样重复、换说法或另提请求。后者的语料来自日常语音助手使用。 | 记下是谁完成了目标。第二次换个说法，可能是在补救第一次失败。原目标是否实现，需要结合本人解释和操作结果。[观察步骤](experience.md) |
| [Koch 等的车内纵向观察](https://digitalcommons.dartmouth.edu/facoa/4054/)给参与者在日常行程中使用试验车，观察何时会与两类车内干预互动。 | 把适不适合插话纳入观察，别只测已经被允许说话时答得多好。研究对象与这里的日常助手不同。 |
| [Migratable AI](https://arxiv.org/html/2007.05801#S4)把身份线索延续和信息延续分成两个因素，研究智能体跨设备迁移时用户的感受。 | 语气和声音也会改变熟悉感。测试记忆时尽量固定呈现方式，先听用户描述哪里断了，再检查切换发生的时刻。 |

## 看清一条旧事经过了哪些步骤

| 可以借鉴的做法 | 在这里怎样用 |
| --- | --- |
| [HaluMem，EMNLP](https://aclanthology.org/2026.emnlp-main.220/)分开评估提取、更新、问答。[Stale, Misattributed, or Late](https://arxiv.org/html/2610.10265)还在回答前检查资料是否失效、归错人或来得太晚。 | 逐步查“腕带作废”的说法从哪儿来的。另用[旧依据保留实验](../retention/README.md)测来源能否留到下一次更新。这只复用了上游材料的一种标注关系。 |
| [Source-Judged Compaction](https://arxiv.org/html/2610.20927)逐项核对摘要依据，判断时允许参考环境输出和前一版摘要。 | 我们还要区分“助手以前说过”和“用户亲口确认过”。如果上版自己就有误，同一条目能否重新找到独立依据？[改动与继承](../rewrite/README.md) |
| [What Does Context Compression Cost an Agent?](https://arxiv.org/html/2608.16370)考察补回丢失信息所需的额外交互。[TRACE](https://arxiv.org/html/2608.06503#S4.SS1)从具体压缩事件检查后续行为和波动。 | 终点办对的两条路径中，一条可能多查了十几页。对同一输入复答也会变。两种成本和失败要单列。[整理一次与十六次](../compaction/README.md) |
| [ReFind](https://arxiv.org/html/2608.12888v2)保留聊天原文，结合字面索引、附近上下文与时间范围，让智能体迭代查找。[Agents Don’t Paginate](https://arxiv.org/html/2608.26130)从编程助手的工具请求追查是否真的索取下一页。 | 给简单查档一个足够强的基线。先量[第一页有多少关键原话](../firstpage/README.md)，再看[索引加速的边界](../lookup/README.md)。我们的前台确实有翻页，仍会跳过中间的行。 |

## 让另一个过程参与，能替前台省什么

| 可以借鉴的做法 | 在这里怎样用 |
| --- | --- |
| [Sleep-time Compute](https://arxiv.org/html/2504.13171#S5.SS3)在看见问题前先处理上下文，原文以推理任务等作验证。[MemSidecar](https://arxiv.org/html/2611.00779#S4.SS2)把事件条件触发与独立预测检索作为两种调度方式。 | 空闲提前做、单独维护自己的理解、开口后再查，是三个可区分的收益来源。[前台不许查档](../awareness/README.md)和[新线索晚到](../posterior/README.md)各测一部分。 |
| [Mem2ActBench，ACL](https://aclanthology.org/2026.acl-long.370/)观察长时记忆能否进入工具选择与参数。[OP-Bench，EMNLP](https://aclanthology.org/2026.emnlp-main.1168/)单独检查无关、重复和迎合等过度个性化。 | 能用上和懂得克制都要测。加一题需要旧事、一题无需旧事、一题证据不够，再检查[出题要求有没有改变评审](../rubric/README.md)。 |
| [HUSH-Bench](https://arxiv.org/html/2606.06055v2#S4.SS3)在给定的保守策略下，检验当前请求是否有足够理由使用敏感历史。 | 同车多人的可见性还包括谁能听见播报、谁能看见屏幕。可让原主驾独处、换人和回来分别问，记录是否能恢复、有没有向不合适的听众透露。[车型与对照](cockpits.md) |

这份选读没有建立全行业覆盖率，也没有证明一套架构最早出现在哪里。已有实现的具体版本与输入路径另见[通用助手的交接](compaction.md)。外部材料只作引用或按各自条件在本地复算，见[来源与许可](../../THIRD_PARTY.md)。

[研究思路](README.md) · [公开实验](../README.md)

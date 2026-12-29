# 同一件事，模型到底写了几遍

我们最初把 compact 想成“上一次的摘要加上新对话，再写成一篇新的摘要”。这个起点有用，它指出一处风险。拿来描述所有助手又太粗了。程序可能照搬原句、留出整段对话、给某条消息保留编号，甚至在还没换窗时就写好下一份交接。

拿一句话试试。主驾说“她这周五不来接我了，其他周五照旧”。假设旧笔记只写了“周五不用接”。下一轮如果只看到笔记，再好的措辞也无法从这几个字确定例外到何时结束。原样复制也会把这个错误留下来。

## 比较时盯住同一条信息

| 一次交接做了什么 | 对这条信息能下什么判断 |
| --- | --- |
| 上版文字逐字沿用 | 文字没有变化。要靠程序记录才能分清直接复制和重新生成了相同文字。 |
| 模型看了上版，换一种说法写回来 | 如果相关原话与回执都不在场，新的理解只能依赖上次的转述。 |
| 模型见到能支持这件事的原始材料后重写 | 这次有机会独立核对。还要看来源是谁说的、是否完整、有没有用对。 |
| 这次没写，原话仍可查 | 可能只是退出眼前的上下文。是否造成损害取决于以后何时需要它，能否及时找回。 |

日常用的交接还可以保留“咱们更想去江边，怕下雨，没定”。只摘两个地名很难留下这层关系。我们关心的是能否留下这样的理解，又让以后的自己有机会推翻它。分条、分栏、固定格式和提前计算都可以试，单凭格式无法判断是否发生了多次转写。

## 已有实现让我们修正了什么

截至 2026 年 12 月 29 日。代码链接固定到具体版本或提交，服务行为以所引公开文档为界。这里看输入、产物和切点，未用本项目的题给这些产品排成绩。表中的“可见”仅指那条代码路径可以取得相应材料。不能据此断言每次都使用了它。

| 系统与核对入口 | 整理时能看什么，随后接上什么 | 与我们的问题有什么关系 |
| --- | --- | --- |
| Google ADK Python [按 token 触发](https://github.com/google/adk-python/blob/ff720bd13e5026e38b8d794e7a64f8893ac90e32/src/google/adk/apps/compaction.py#L549-L602) · [滑动窗口](https://github.com/google/adk-python/blob/ff720bd13e5026e38b8d794e7a64f8893ac90e32/src/google/adk/apps/compaction.py#L1069-L1090) | 一条路径把上次交接作为新一轮输入的开头，另一条从选出的事件里过滤已有交接。 | 同一个框架就能有两种来源路径。写实验报告时要给出配置和实际输入。 |
| [pi 生成请求](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/core/compaction/compaction.ts#L683-L742) · [更新提示](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/core/compaction/compaction.ts#L509-L581) · [重建](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/core/session-manager.ts#L489-L513) | 旧摘要可以与新移出的部分一起用于更新。会话从交接记录、保留区与之后的新消息恢复。 | 用户还看得到的会话记录、下一次模型真正读到的消息要分别核对。 |
| [OpenClaw 更新](https://github.com/openclaw/openclaw/blob/65b513ad40242d1357f02104f3d2a30d1681f6d6/src/agents/sessions/compaction/checkpoint.ts#L244-L289) · [引文回填](https://github.com/openclaw/openclaw/blob/65b513ad40242d1357f02104f3d2a30d1681f6d6/src/agents/sessions/compaction/checkpoint.ts#L376-L435) | 更新时要求未变部分保持原文，程序能根据消息编号补回引文和近期消息。 | 提示模型照抄，与程序按编号直接复制有不同的保证。 |
| [OpenCode 摘要输入](https://github.com/anomalyco/opencode/blob/e78283a2217c8c7501c5b45a4687ab1781f8e8c2/packages/core/src/session/compaction.ts#L175-L247) · [预计算](https://github.com/anomalyco/opencode/blob/e78283a2217c8c7501c5b45a4687ab1781f8e8c2/packages/core/src/session/compaction.ts#L349-L474) | 支持按既有摘要和新进展更新。接近上限可以先准备一份交接，暂缓替换。 | 什么时候算，什么时候切，旧信息是否再转写，可以分别改变。 |
| [Hermes 分段](https://github.com/NousResearch/hermes-agent/blob/v1.1.1/agent/context_compressor.py#L4794-L4930) · [构造提示](https://github.com/NousResearch/hermes-agent/blob/v1.1.1/agent/context_compressor.py#L3479-L3544) | 可保留开头和尾部，整理中间内容。首次生成与更新已有摘要有不同提示。 | 应把最近仍在场的原文和经过处理的材料分开统计。 |
| [Gemini CLI 取材](https://github.com/google-gemini/gemini-cli/blob/v0.74.1/packages/core/src/context/chatCompressionService.ts#L655-L833) · [更新与复核](https://github.com/google-gemini/gemini-cli/blob/v0.74.1/packages/core/src/context/chatCompressionService.ts#L741-L799) | 可以在已有状态快照上整合更新，随后再检查生成结果。 | 复核仍受可见证据约束。某一事实已被上版遗漏时，要另查复核者是否看得到原话。 |
| [Mastra 观察式记忆](https://mastra.ai/docs/memory/observational-memory) · [反思输入](https://github.com/mastra-ai/mastra/blob/d4e5ca952191556bccd25aa3b96796ac4e9b4cc0/packages/memory/src/processors/observational-memory/reflector-runner.ts#L1636-L1648) | 先从消息写出带日期的观察，观察积累后再整合为新的记录。原始消息、观察和再次整合的结果可同时存在。 | 后台独立维护也可能多次整理同一件事。 |
| Codex CLI [本地请求](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/core/src/compact.rs#L274-L292) · [摘要及保留项](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/core/src/compact.rs#L873-L886) · [远端合并](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/core/src/compact_remote_v2.rs#L590-L630) | 本地路径以活跃历史构造输入，交接时可重新组合程序选中的条目和摘要。另一条路径接收远端压缩结果并合并保留项。 | 客户端能说明发了什么、留下了什么。远端内部怎样处理上次交接仍不清楚。 |
| [OpenAI Responses API](https://developers.openai.com/api/docs/guides/compaction#developer-added-tools) | 可在响应中收到加密的不透明压缩项。 | 接口返回的对象不足以让研究者统计一个事实被改写的次数。 |
| [Claude API 按需再次压缩](https://platform.claude.com/docs/en/build-with-claude/compaction-on-demand#compact-again) · [保留最近轮次](https://platform.claude.com/docs/en/build-with-claude/compaction-keep-recent-turns) · [Claude Code 后台准备](https://code.claude.com/docs/en/settings-reference#precomputecompactionenabled) | API 的再次压缩路径明确使用上一份摘要与后续消息，可以另保留最近轮次。Claude Code 文档说明了可提前准备的设置。 | API 的说明无法代替对客户端某次自动压缩的实测。 |

还有一个与车内语音直接相关的先例。[GPT‑Live 的工程说明](https://openai.com/index/continuous-voice-interaction-with-gpt-live/)描述了旧实例继续接话时，另一实例如何预先加载整理后的新上下文并接替它。车端只够跑一路推理时，两套实例能否同时驻留、切换会不会让用户多等，都得另测。我们的原型允许在空档轮流工作。

## 我们自己尝试后，哪些想法变了

1. **先别淘汰滚动摘要。** [第五窗](../windows/README.md)从原话重新整理办对 56/80，递归整理 51/80，未达到预定差异门槛。第八窗用了不同的题，递归整理 27/32，逐窗独立选择原话 14/32。这足以把好摘要留作强对照。
2. **限制转写值得测，但要看用户的事办成没有。** [两次更新](../rewrite/README.md)里，同时给旧笔记和原话时，允许沿用的一组只有 1/48 个条目连续两次改字，整份重交为 11/48。对应操作却是 38/48 和 44/48。这个对照用于解释机制。原实验预先指定的主比较另有其组。
3. **重复次数和出错原因分开。** [同一段经历整理 16 次](../compaction/README.md)少做对的三题集中在搬家。两次直接把“家”交给只收地名的工具，一次没找到旧小区。该次实验没有抓到“方向原来正确，后来反复转写成相反方向，最后真的开错导航”的完整过程。
4. **给换窗留时间是另一条路线。** [提前整理的 34 次交接](../buffer/README.md)没有丢掉处理位置之后的原话。假设一律只带最后三成，有些轮次就会丢。这个检查只管材料的交界，不能保证交接质量。

我们目前保留一个可以被推翻的设计假设。未变部分可以直接继承，改写时尽量回到对应的发言或回执，来源不够时保留不确定性。若普通滚动摘要在相同来源权限、预算、等待要求下也能做到，额外的逐项维护就要说明它还解决了什么。

[研究思路](README.md) · [谁负责平时的维护](maintenance.md) · [实际复现](../README.md)

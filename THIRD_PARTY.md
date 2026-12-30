# 材料来源与许可

**PersistentPilot 的原创部分采用 [MIT](LICENSE)。** 包括模拟器、界面、实验程序、文档、项目自拟的提示和虚构场景，以及实验记录中贡献者有权许可的部分。复制或分发本软件或其实质部分时，请保留版权声明和许可声明。[MIT 标准文本](https://opensource.org/license/mit)

外部项目、数据集、模型服务和第三方内容保留各自的权利与条款。以下说明用于区分材料来源，不给 MIT 增加条件。

**In brief.** The [MIT license](LICENSE) covers the project's original code, documentation, synthetic examples and the parts of the records that contributors have the right to license. This includes AI-assisted work. Saved model outputs are research evidence and may contain errors or third-party material. The license grants no rights to upstream datasets, external software or model services. The two source datasets and Qwen Audio Agent sources are supplied separately by their respective publishers.

## 仓库里有什么

| 材料 | 来源和可复查范围 |
| --- | --- |
| [模拟座舱](cabin.html)与预览图 | [虚构路网](sim/city.js)、车辆、界面和封面由本地代码与 SVG 绘制。曲谱与合成过程见 [audio.js](sim/audio.js)。预览图是模拟页面截图。未附外部地图瓦片、录音和字体文件。 |
| [实验程序](research/README.md)与自拟输入 | 车辆、旅程、乘员和操作均为模拟。项目使用 AI 辅助编程、撰写和整理实验。专题分别说明哪些是预定脚本、模型生成、固定评审和程序计算。 |
| [跨车程检索](research/encounter/README.md)、[校门](research/calendar/README.md)、[座位](research/audience/README.md)与[岔话](research/opening/README.md) | 自拟的虚构车程与对话。另含模型作答或评阅、模拟器观测、排序权重和分词计数。部分专题复用早期故事。公开回放不含账号、宿主原始日志、模型权重或分词词表。 |
| [逐次调用](research/archive/README.md)、[反复整理](research/compaction/README.md)等专题记录 | 含模型生成的答复、笔记、工具请求或评分。保留失败内容供分析。记录可能有误、与他人输出相似或涉及第三方材料。不能据此推定每段文字都有独占权或均经人工逐条审查。 |
| [研究笔记](research/notes/README.md) | 以项目自己的文字讨论论文、厂商披露和开源实现，原文链接就近列出。未打包论文全文、厂商宣传图、上游提示词文件或项目源码。 |

实验所用服务的合同与本仓库许可分开。使用 OpenAI 服务时，按账号和采集时的有效约定核对[个人使用条款](https://openai.com/policies/terms-of-use/)、[服务协议](https://openai.com/policies/services-agreement/)及适用的[分享与发布政策](https://openai.com/policies/sharing-publication-policy/)。这些文件涉及输出归属、相似输出、研究发布和使用输出开发竞争模型等不同问题。仓库不提供模型、账号、服务使用权或对第三方内容的额外授权。

## 哪些原件需要另外取得

普通离线回放不需要下列数据集或外部项目源码。重做上游分析时，请自行核对取得、使用及再分发的条件。建议把自备的材料放在仓库外。

| 上游与固定版本 | 本仓库分发的内容 | 未随包提供的内容及许可说明 |
| --- | --- | --- |
| [VehicleMemBench](https://huggingface.co/datasets/callalilya/VehicleMemBench/tree/b59b39de02137ea73f8328b7f0ac9a3a7bb2ed81) · callalilya | [容量计算与重数脚本](research/capacity/RECOUNT.md)、50 份历史的编号、字节数、校验值和 2,431 个逐日 token 计数 | 不含上游对话、题目、答案和评测代码。2026-12-29 核对该版[元数据与文件清单](https://huggingface.co/api/datasets/callalilya/VehicleMemBench/revision/b59b39de02137ea73f8328b7f0ac9a3a7bb2ed81)时未见明确许可证标记或独立许可文件。访问公开页面不能代替再分发授权。 |
| [HaluMem](https://huggingface.co/datasets/IAAR-Shanghai/HaluMem/tree/cb04336aa1b732d4b24f5186c552456b4099806e) · IAAR-Shanghai | [保留策略的实现](research/retention/README.md)、汇总统计和校验值 | 不含上游对话、标注、重排文本或逐人材料。[数据页](https://huggingface.co/datasets/IAAR-Shanghai/HaluMem)标注 [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/)，该授权独立于本项目 MIT。 |
| [Qwen Audio Agent v2.3.0](https://github.com/QwenAudio/qwen-audio-agent/tree/399fda964338fa8fa3a683a3330bda230a79efca) | [接口说明](interfaces/README.md)与项目自编的[对照方法](research/qwen/README.md) | 不含上游源码、示例、依赖与模型。上游采用 [Apache-2.0](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/LICENSE)，另见 [NOTICE](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/NOTICE) 与[组件声明](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/THIRD_PARTY_NOTICES.md)。 |

## 外部工具和参考资料

- [Node.js](https://nodejs.org/) 和 [Python](https://www.python.org/) 由使用者安装。离线回放使用内置模块与标准库。完整分词复算另需 [tiktoken](https://github.com/openai/tiktoken/blob/main/LICENSE) 和指定词表。仓库不分发这些程序或词表。
- [可选联网试用](docs/run.md)通过子进程调用本机已安装的 [Codex CLI](https://github.com/openai/codex/blob/main/LICENSE)。CLI 的开源许可与模型服务条款分别适用。未附 CLI、登录材料或权重。
- Android Automotive、COVESA VSS、LiveKit 等仅作[接口设计参考](interfaces/README.md)。文中品牌和项目名称用于指明研究对象。

如发现来源或归属需要更正，请提供仓库文件、对应上游及可核对的版本。请勿附个人日志、未获许可的数据或凭据。

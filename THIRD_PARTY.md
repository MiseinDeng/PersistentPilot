# 外部项目与材料来源

本项目的原创代码、文档和示例采用 [MIT](LICENSE)。下表说明如何复查材料来源。引用的外部作品和单独安装的软件仍按各自条款使用。本仓库没有给外部作品重新授予 MIT 许可。

| 内容 | 仓库中的使用方式 |
| --- | --- |
| 车辆与浏览器页面 | 地图由 [city.js](sim/city.js) 的虚构路网生成。车辆、界面图形和封面由本地 SVG 与绘制代码生成。曲谱和合成过程见 [audio.js](sim/audio.js)。预览图为模拟页面截图。没有打包外部地图瓦片、录音或字体文件。 |
| [Node.js](https://nodejs.org/) 和 [Python](https://www.python.org/) | 使用运行环境提供的标准库，包括 Node 的 SQLite 模块。没有附带解释器、二进制扩展或安装依赖。 |
| [Codex CLI](https://github.com/openai/codex) | 可选适配器通过本机子进程使用已安装的 CLI。没有打包该项目源码、可执行文件、登录材料或模型权重。[上游许可](https://github.com/openai/codex/blob/main/LICENSE) |
| [VehicleMemBench](https://huggingface.co/datasets/callalilya/VehicleMemBench) 与 [tiktoken](https://github.com/openai/tiktoken) | 容量实验仅提供本项目计算的逐日 token 数和汇总数。数据版本与方法见[实验说明](research/capacity/README.md)。未分发该数据集的对话、题目、参考答案、分词词表或评测代码。 |
| [HaluMem](https://huggingface.co/datasets/IAAR-Shanghai/HaluMem) | IAAR-Shanghai 数据页标注 [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/)。[保留策略试验](research/retention/README.md)提供本项目的分析代码、汇总数和校验值。复算需自行取得符合上游条件的原始快照。 |
| [Qwen Audio Agent](https://github.com/QwenAudio/qwen-audio-agent)、Android Automotive、COVESA VSS、LiveKit | 作为[接口设计参考](interfaces/README.md)列明。未包含这些项目的源码、示例实现、资源包或模型。[Qwen Audio Agent 上游许可](https://github.com/QwenAudio/qwen-audio-agent/blob/main/LICENSE) |
| 模拟实验 | 车辆、对话和参与者均为虚构。实验目录区分手写场景、固定脚本、保存的模型输出与程序测量。保留的模型答复是实验记录，不能据此取得模型服务、账号或模型本身的使用权。 |

如发现材料归属需要更正，请给出文件路径、对应上游和可核对的版本。不要附上个人日志或登录信息。

# 千问座舱示例怎样接回前情

这里复查 Qwen Audio Agent 的开源座舱示例，考察任务进度、对外呈现和谈话内容分别怎样恢复。组件固定在 `v2.3.0` 的提交 `399fda964338fa8fa3a683a3330bda230a79efca`。场景和判据由本项目编写，位置、乘员和发言均为虚构。 [上游版本发布](https://github.com/QwenAudio/qwen-audio-agent/releases/tag/v2.3.0) · [座舱示例说明](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/examples/smart-cockpit/README.md)

## 离线运行

在仓库根目录运行，使用 Node.js 24 或更新版本。默认命令只打印用法。第二条命令需要将 `PATH` 换成自行准备的固定版本源码根目录，目录中应有 `LICENSE`、`NOTICE`、`THIRD_PARTY_NOTICES.md`、`examples`、`server` 和 `shared`。可从上游版本页取得源码归档，保留原始文件内容与换行符。已有同版本的本地精简快照也可使用。 [固定版本源码 ZIP](https://github.com/QwenAudio/qwen-audio-agent/archive/399fda964338fa8fa3a683a3330bda230a79efca.zip)

```sh
node research/qwen/compare.mjs
node research/qwen/compare.mjs --source "PATH"
```

[文件清单与 SHA-256](upstream.mjs)固定 15 个模块和 3 份上游许可文件。校验全部通过后才加载已核对的模块字节。测试用空配置调用近期对话的格式化函数，重启通过序列化内存日志模拟，摘要回调只返回本项目写的固定结果。脚本无需安装依赖、登录、网络或服务器，仅读取指定的源码文件，输出断言结论和计数。

## 观察

| 对照 | 这个版本在当次测试中的表现 |
| --- | --- |
| 后台做完与前台说过 | 只有任务结果时，前台恢复的近期文字也可以包含它。补上一条措辞完全相同的呈现记录，近期文字一样，协调模块记录可区分两种情况。改用另一种呈现措辞，前台文字随之变化。 [任务结果投影](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/server/src/conversation/task-result-projector.mjs) · [前台筛选](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/server/src/conversation/frontend-conversation-projection.mjs) |
| 完成顺序与呈现顺序 | 固定两个任务的完成顺序，只交换呈现记录的顺序。两支后台历史相同，前台最后一项不同。同档案同会话可以恢复近期消息，另一个档案或会话没有这些消息。 [后台任务历史](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/examples/smart-cockpit/agent/agent-history.mjs) · [前台日志恢复](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/server/src/app/session-conversation-history.mjs) |
| 窗口与新实例 | 输入 45 条前台消息，恢复最近 40 条。写入 51 轮后台请求与答复，可取最近 49 轮，新建后台历史实例为空。两个数字的单位不同。 [前台近期窗口](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/shared/conversation-history.mjs) · [后台任务历史](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/examples/smart-cockpit/agent/agent-history.mjs) |
| 摘要能看到什么 | 1、3、4 条用户消息分别触发 0、0、1 次摘要回调。模拟两次停车的发言时间不同、文字相同，回调收到的文字一样。把各自地点写进发言后，回调才收到地点区别。模拟经过五天后，仍能按话题找到固定入库结果。 [会话摘要组件](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/server/src/conversation/session-summariser.mjs) · [摘要检索组件](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/server/src/conversation/session-digest.mjs) |

呈现记录无法证明声音已播完或乘员听到了。这里测的是组件怎样处理给定记录，尚未覆盖实车、完整调度、语音链路及摘要模型生成质量。PersistentPilot 的模拟实验另有[按实际播报接续的回放](../interrupt/README.md)和[多轮沿用及重建的对照](../continuity/README.md)。

## 上游许可

本目录自写的对照逻辑与说明适用本项目的 [MIT 许可](../../LICENSE)。自行取得的 Qwen Audio Agent 源码适用其固定版本的 Apache 2.0 许可和相关声明，独立于本项目的 MIT 许可。上游源码、原测试、提示词、输出档案及许可文件只由读者自行取得。 [上游 LICENSE](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/LICENSE) · [上游 NOTICE](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/NOTICE) · [上游 THIRD_PARTY_NOTICES](https://github.com/QwenAudio/qwen-audio-agent/blob/399fda964338fa8fa3a683a3330bda230a79efca/THIRD_PARTY_NOTICES.md)

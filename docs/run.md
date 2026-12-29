# 运行指南

## 本地座舱

双击 [cabin.html](../cabin.html)，也可以打开源码入口 [index.html](../index.html)。网页通过模拟时钟驾驶、接打虚构电话、播放合成音频。用「实验台」比较相同请求在不同前情下有哪些依据。手动保存和导出会留下输入、操作、车况，完整存档可包含多个虚构账号。

## 本地终端

```sh
node tools/probe.cjs --list
node tools/probe.cjs 13 A
node tools/probe.cjs 13 B
node journey/visit.cjs --demo
```

前两种分支都只输出助手能看到的资料。停车演练的回复是固定文本。试试 `/car`、`/temp 23`、`/play` 和 `/pause`。`/quit` 结束后可选填反馈，`/exit` 直接退出。反馈在助手关闭后写入，不进入下一次模型窗口。

试驾结束会打印本机档案目录，默认在系统临时目录。用 `node journey/visit.cjs --demo --resume="档案目录"` 模拟下一趟，`node journey/visit.cjs --blind "档案目录"` 只看屏幕呈现的过程，`--detail` 另加工具与窗口记录。带空格的实际路径要加引号。

## 选择联网模式

仅使用虚构数据。请先确认你愿意让选定的服务处理发言、提示、可见车况、相关历史和工具回执。联网运行可能产生用量或费用。需要自己安装并登录兼容的 Codex CLI，且账号能使用实验配置。项目测试时配置为 `gpt-6-luna` 和 `low`。这些标识不保证对其它账号或版本可用。适配器会核对只读临时线程、额外指令来源和模型设置，遇到不兼容会中止。也可以[注入自己的适配器](architecture.md)。

```sh
node journey/console.cjs --live
```

输入一段虚构对白，等回答后用 `/idle` 试着整理、`/book` 查看笔记、`/window` 重建窗口，再继续聊。用 `/off` 和 `/on` 模拟断电与重新上车，`/driver 苏晴` 换主驾。`/ring`、`/answer`、`/end` 可以打断分段播报。`/state` 查看状态，`/quit` 退出。加上 `--trial` 可试验暂停播报分页、地点关联和空闲复核。接续时传回启动时显示的存档名。

[双角色原型](../duo/pilot.cjs)的独立入口是 `node duo/run.cjs --live`。输入 `/context` 看这一轮的上下文，`/rest` 给一次整理机会。`journey/visit.cjs --live` 使用停车试用流程。

**本机存档没有加密。** 交互终端和双角色原型分别在用户主目录的 `.persistentpilot/journey` 和 `.persistentpilot/duo` 下生成运行记录。双角色原型另导出完整复查文件。停车试用可自行指定新目录。临时模型线程不等于本地自动删除日志。不要公开这些存档或用它们代替脱敏样例。

# 重新采集一条交接链

默认的 [replay.cjs](replay.cjs) 只读发布时的固定回答。这里用 [resample.cjs](resample.cjs) 从第一条原话开始，每次把刚生成、处理好的内容交给下一次。建议先用一个目标跑通流程。以下命令都在仓库根目录执行。

## 无账号、无网络

```sh
node research/compaction/replay.cjs --list
node research/compaction/resample.cjs --demo homea-R16-now trial.jsonl
node research/compaction/replay.cjs --file trial.jsonl --chain homea-R16-now
node research/compaction/replay.cjs --file trial.jsonl --trace homea-R16-now
node research/compaction/resample.cjs --demo homea-R16-now --resume=trial.jsonl
```

这条链有 16 次整理和 1 次前台。`--demo` 是一个故意很弱的脚本，固定取第一行，只认识搬家与“回家”这个说法。它用来检查输入、工具、存档和判分的连接，不能用其分数评估模型。将题号换为 `all` 会运行整套 288 次和按首答差异决定的 0 至 16 次复答。`--analysis` 和 `--cost` 仅适用于完整批次。

文件首行记录格式、目标和适配器种类。每次完成就追加一行，包括题号、输入校验值、答复、工具名与实参、执行轨迹校验值、交接或得分的校验值，以及可获得的用量和耗时。新采集拒绝覆盖已有文件。`--resume=` 会按原先顺序核实已有前缀再接着跑。同名文件末行损坏时请保留副本，另存前面完整的行，末尾保留换行。未保存的最后一次请求有可能已产生服务用量。

## 接自己的模型

可以直接使用本机兼容的模型服务或本地推理引擎。在项目之外准备受信任的 CommonJS 文件，导出一个含 `generate` 方法的对象。这个文件会在本机运行，请只使用自己检查过的代码。可先按下面的最小例子验证工具接口。

```js
// my-model.cjs
module.exports = {
  async generate({role, instructions, prompt, tools, invoke}) {
    if (role === 'side') {
      const result = await invoke('read_history', {from: 1, to: 1})
      return {text: result.rows[0][3]}
    }
    return {text: '我不确定。'}
  }
}
```

```sh
node research/compaction/resample.cjs --adapter=../my-model.cjs homea-R16-now other.jsonl
node research/compaction/replay.cjs --file other.jsonl --show homea-R16-now
```

接入真实模型时，把示例里的固定答复换成自己的模型调用。每次 `generate` 从空对话开始，向模型提供 `instructions`、`prompt` 和 `tools`。工具定义有 `name`、`description`、`inputSchema`。当模型要求调用工具，执行 `await invoke(name, args)`，把返回值交回同一个模型回合，直到生成最终回答。`args` 为已解析的对象。不要把未来对白、题号对应的目标、答案文件或判分结果加到请求里。

返回 `{text}`。可附 `usage: {input, output, cached}`，未知时保持缺省。返回 `thread` 时要实现 `release(thread)`。可选 `close()` 用于收尾。完整适配器可参考 [Luna](../../duo/luna.cjs)。续跑会核对自定义适配器入口文件的内容摘要，无法检查服务端版本、环境变量、外部依赖和随机性。请自行另记这些条件。

## 可选的联网采集

以下指令会把合成对话和模拟工具回执发送给模型服务，可能产生费用。需要自己安装并登录兼容的 Codex CLI，且账号具备指定模型权限。适配器检查模型和线程隔离设置，未通过会停止。选择新文件名，先跑一条小样本。

```sh
node research/compaction/resample.cjs --live homea-R1-now fresh.jsonl
node research/compaction/replay.cjs --file fresh.jsonl --trace homea-R1-now
```

R1 单题仅需一次整理和一次前台。全量联网重采请自行评估约 288 至 304 次生成的成本后再选择 `all`。默认检查不会开启联网采集。公开的重采入口遇到错误会停止，可修复后手动续跑。已归档和新采的两组用同一套场景、材料、模拟器、提问顺序和判据，宿主重试方式及服务状态可能不同。

## 报告新结果

请注明模型、服务和适配器版本，是否开启记忆或外部指令、推理强度、采样参数、每个条件重复次数和中断情况。比较时保留首次回答，把额外复答单列。若改了故事、窗口、查档、提示或判据，请标出修改。原始请求和本地日志可能含个人路径和账号信息，不要直接上传。

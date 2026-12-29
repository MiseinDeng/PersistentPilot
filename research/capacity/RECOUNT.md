# 从原始快照重数逐日 token

`recount.py` 从有权访问的本地 VehicleMemBench 快照重数 50 份历史，逐项对照 `token-counts.json` 的 2,431 个日计数。输入通过 `--data` 指定，支持包含 `history/` 的快照目录，也支持直接指定里面的 `history` 目录。快照版本为 `b59b39de02137ea73f8328b7f0ac9a3a7bb2ed81`。 [上游固定版本](https://huggingface.co/datasets/callalilya/VehicleMemBench/tree/b59b39de02137ea73f8328b7f0ac9a3a7bb2ed81)

核查时未在该版本的元数据与文件清单中看到明确的许可标记或独立许可文件。原件未随包发布。请按自己取得的权限使用该数据集，详见[材料来源与许可](../../THIRD_PARTY.md)。只复算[容量推演](README.md)无需提供原件。

准备好预先安装 `tiktoken 0.9.0` 的 Python 3.10 或更新环境，以及本地 [o200k_base 词表](https://openaipublic.blob.core.windows.net/encodings/o200k_base.tiktoken)。在仓库根目录运行以下命令。

```sh
python -B research/capacity/recount.py --data /path/to/local/VehicleMemBench --bpe-file /path/to/local/o200k_base.tiktoken
```

如果已有 tiktoken 缓存，可以省略 `--bpe-file`。脚本按 `TIKTOKEN_CACHE_DIR`、`DATA_GYM_CACHE_DIR`、当前用户的临时缓存顺序寻找同一版本的本地 rank 文件，并核对其 SHA-256 后直接装入分词器。整个入口只读取本地文件。

`history-digests.json` 只保存每份历史的编号、字节数和 SHA-256。每份输入都先核对原始字节，再按 UTF-8 解码并去掉文件开头的 BOM。用行首时间戳的日期切分，时间戳、说话人、换行和继续行都留在正文里。跨天出现同一个日期或没有时间戳会报错。在每份历史内，逐日分词拼接出的 token 序列还必须与整份一次分词得到的序列完全一致。计量结果按 `history_1.txt` 至 `history_50.txt` 的顺序与公开表逐项比较。失败时只给出文件编号、序号及计数等诊断。

快照缺失时，以下命令可以分别核对公开文件和合成输入上的处理逻辑。

```sh
python -B research/capacity/recount.py --self-test
python -B research/capacity/recount.py --self-test --bpe-file /path/to/local/o200k_base.tiktoken
python -B research/capacity/replay.py
```

第一条测试分日、续行和错误输入。第二条还用固定分词器测试合成文本。第三条从随仓库提供的数字表复算容量结果。原始历史重数需要本地快照。上游评估问题和标签不属于这里的输入。

## 座舱和工具占多少

[项目自有模拟回合](cabin-samples.json)另附 32 次前台的当前车况、角色指令、工具定义以及 47 次调用。用下面的命令可以核对每轮用量和进入容量实验的六项观测值。只依赖本地分词器和词表。

```sh
python -B research/capacity/cabin.py --bpe-file /path/to/local/o200k_base.tiktoken
```

按紧凑 JSON 单独编码各字段。9 次查档的返回正文占全部回执的约 75%。把全部工具名和参数一起计入时，查档约占工具文本的 69%。这里保存了分词用到的字段，试验只计算文本长度。

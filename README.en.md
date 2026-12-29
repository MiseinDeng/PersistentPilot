# PersistentPilot

[中文](README.md) · [Experiments](research/README.md) · [Architecture](docs/architecture.md)

Will the driver still feel they are talking to the same assistant after a restart, a change of passenger, or a context rollover?

PersistentPilot studies context and session continuity in a Chinese-language simulated cabin called Lanxing. It separates events in the car, observations available to the assistant, and actions the car actually carried out.

## Reproduce a failure

A driver cancelled one of two requests. A first update marked the wrong request as cancelled. The next update copied that mistake exactly. Run both endings to inspect the handoffs and resulting actions.

```sh
node research/rewrite/replay.cjs --case e7-u-h-q0
node research/rewrite/replay.cjs --case e7-u-h-q1
```

The [experiment index](research/README.md) lists the reproduction steps. The [archive](research/archive/README.md) covers 11,625 completed calls from 27 earlier groups, many sharing the same history. The [compaction study](research/compaction/README.md) lets you sample a fresh trajectory using your own model. The archived results and instructions are primarily in Chinese.

![Fictional road network, seats and simulated cabin controls](assets/cockpit.png)

## Try it offline

Download and extract the repository. Open [cabin.html](cabin.html) locally in a browser. Go to **实验台 → 对照 → 13** and compare both histories. The same venues appear on the display, but a call interrupts the spoken list at two different times.

With Node.js 24, run these commands from the project root. No package installation or login is needed.

```sh
node research/handoff/replay.cjs
node tools/probe.cjs 13 A
node tools/check.cjs --all
```

The first command replays model decisions about music the driver never mentioned. The assistant originally observed playback. After a context reset it had the conversation but lost the earlier state. Returning that state with the lookup changed its action in this example. The replay uses saved answers and local vehicle logic. The last command adds Python 3.12+ checks. Omit `--all` to run only the Node.js checks. Full external dataset recounts require separately obtained snapshots.

The [compaction experiment](research/compaction/README.md) varies how often the same synthetic history is summarized. The [capacity model](research/capacity/README.md) uses Python’s standard library and published length measurements. Neither estimates real-world failure rates.

Use `node tools/build.cjs` after editing the browser sources. [Live trials](docs/run.md) require explicit opt-in, a compatible local CLI and your own account. Inputs can be transmitted to a model provider and saved locally. Use fictional data only. This project has no connection to a real vehicle.

[MIT license](LICENSE) · [External software and data](THIRD_PARTY.md) · [Contributing](CONTRIBUTING.md)

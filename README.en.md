# PersistentPilot

[中文](README.md) · [Research notes (Chinese)](research/notes/README.md) · [Experiments](research/README.md) · [Architecture](docs/architecture.md)

PersistentPilot studies **persistent in-car agents**. We want people to get into their car years from now and still feel they are talking to the same assistant.

## What should carry over between drives?

Imagine a conversation that spans three days.

> On Thursday, you and the assistant are planning a family trip for the weekend. You look at a riverside trail on the map. That's where you'd like to go, but it might rain. The museum could work too. As you park, you say, “Let's see how it goes.”
>
> On Friday, you listen to a podcast the whole way home.
>
> On Saturday, the sun is out. You get in and say, “Let's go with the river after all.”

“The trail we looked at on Thursday?” would pick up the conversation. You never asked the assistant to save a preference or reopened a chat called “Weekend plans.” You were still deciding together.

Even if the model went through three context windows in those two days, Thursday's tentative plan should stay tentative. And if a month goes by without a single word, that weekend has passed even if the entire conversation still fits in the window.

**How long a model can keep its context and how long an experience should influence the assistant are separate questions.**

The car can tell when a drive ends. It's harder to tell when the people in it have made up their minds. They may switch seats, change their plans or reach over to adjust a setting by hand. The assistant has to work out what a new remark refers to, which assumptions still hold and what can fade. Sometimes the most natural response leaves a remembered detail unspoken.

In Lanxing, our Chinese-language cabin simulator, we compare keeping a session open, updating a rolling summary, looking up original exchanges and reviewing past events in the background. Does the extra work spare the driver a correction or a wait? Could it make a misunderstanding last longer?

One assistant searched its history and found only its own earlier mistake. [Follow the evidence](research/notes/README.md) from that mistake through a later correction to see why we reconsidered how often to rewrite a memory and whether a separate background assistant is necessary. The notes also cover [in-car systems](research/notes/cockpits.md), [compaction in existing agents](research/notes/compaction.md), [related research](research/notes/literature.md) and [a proposed user study](research/notes/experience.md).

> The project author shaped the research questions and design choices. AI tools assisted with code, experiments and drafting. The records include model-generated answers and evaluations. All driving scenarios are fictional.

## Does the old instruction still apply?

A child usually leaves choir at 5:40 through the west gate. The driver later mentions that repairs will move pickup to the north gate “next week.” Today is Friday, March 13. If the news was current when the driver mentioned it on March 3, use the north gate. If they mentioned it on March 10, use the west gate.

In [two simulated histories](research/calendar/README.md), the archive retained the event clock. The retrieval experiment passed along turn numbers, trip numbers and both sides of the dialogue. Both sources were present, yet the two histories now looked identical. We are exploring whether background work can help track **when an interpretation applies**, retain its sources and withdraw it when circumstances change. [Design and proposed tests](research/notes/validity.md)

An earlier experiment gave a model [93 opportunities to link old and new remarks](research/encounter/README.md) after parking. Both marked sources reached the front end for 19 of 24 questions under the original parser. Accepting two more output formats after inspecting the responses brought this to 22. A lexical method using the same model-selected trips covered the very same 22 questions. This measures source coverage. [21 recorded replies](research/calendar/README.md) separately examine how the assistant used the school notice.

```sh
node research/calendar/replay.cjs --pair
node research/encounter/replay.cjs --case jin2
```

## Reproduce a model error

In a simulated drive, the driver asked the assistant to turn off a rear reading light and adjust the passenger's temperature, each on a different cue. The driver later cancelled the first request. The assistant marked the temperature change as cancelled and copied that mistake into the next handoff. Try the two cues separately. The light goes off when it should stay on, and the temperature never changes.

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

## What can we test?

| Question | Experiment |
| --- | --- |
| Does rebuilding a session change what the assistant does? | [Session continuity](research/continuity/README.md) |
| What happens to a past observation the driver never put into words? | [Cabin state at handoff](research/handoff/README.md) |
| After repeated handoffs, was a detail changed, omitted or hard to find again? | [Repeated compaction](research/compaction/README.md) |
| Can a new clue bring back an earlier detail that seemed irrelevant? | [Reviewing past evidence](research/posterior/README.md) |
| What does the assistant already know before it can look anything up? | [Prepared context](research/awareness/README.md) |
| Does the background worker need its own persistent session? | [Thread retention](research/carry/README.md) · [Division of work](research/duty/README.md) |
| Did a correct answer have supporting evidence? | [Passenger presence](research/audience/README.md) · [Ranking after an interruption](research/opening/README.md) |
| Does preparing a handoff at 70% leave enough room? Do shorter updates cut latency? | [Handoff boundaries](research/buffer/README.md) · [Prefix reuse](research/prefix/README.md) |
| How much window space do tool responses take up? | [Capacity estimates](research/capacity/README.md) |

The riverside story illustrates the experience we want. Our synthetic trials let us trace what the assistant could observe, what it said and what the car actually did. Whether people feel that continuity over years of use remains an open question.

## Development

Use `node tools/build.cjs` after editing the browser sources. [Live trials](docs/run.md) require explicit opt-in, a compatible local CLI and your own account. Inputs can be transmitted to a model provider and saved locally. Use fictional data only. This project has no connection to a real vehicle.

The [MIT license](LICENSE) covers original contributions to the extent contributors can license them. Third-party material and services retain their own terms. Source code from Qwen Audio Agent and the original VehicleMemBench and HaluMem datasets are excluded.

[Sources and licensing](THIRD_PARTY.md) · [Contributing](CONTRIBUTING.md)

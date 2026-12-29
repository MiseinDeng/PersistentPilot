"""Reproduce the four capacity comparisons from bundled token counts."""

import argparse
import json
from pathlib import Path
from statistics import median
from typing import NamedTuple


WINDOW = 256 * 1024
OTHER_RESERVE = 8192
CALLS_PER_RECORDED_DAY = 10
REPEATS = 20


class Result(NamedTuple):
    first_switch_day: int
    switches: int
    carried_tokens: int


def ceil_div(numerator, denominator):
    return (numerator + denominator - 1) // denominator


def replay(days, history_room, arrival_extra, carry_extra):
    preparation_limit = ceil_div(7 * history_room, 10)
    if not 0 <= carry_extra <= arrival_extra:
        raise ValueError('Carry overhead must be between zero and the arrival overhead.')

    used = 0
    prepared_through = None
    first_switch_day = switches = carried_tokens = 0
    for index, raw_tokens in enumerate(days):
        arriving = raw_tokens + arrival_extra
        if not 0 < arriving <= history_room:
            raise ValueError('Every recorded day must fit into an empty history window.')

        while used + arriving > history_room:
            # A prepared prefix stays visible up to the capacity switch.
            # Without preparation, the loaded days retire synchronously.
            retain_from = index if prepared_through is None else prepared_through
            used = 0
            prepared_through = None
            for retained in range(retain_from, index):
                used += days[retained] + carry_extra
                if prepared_through is None and used >= preparation_limit:
                    prepared_through = retained + 1
            carried_tokens += used
            switches += 1
            if first_switch_day == 0:
                first_switch_day = index + 1

        used += arriving
        if prepared_through is None and used >= preparation_limit:
            prepared_through = index + 1

    return Result(first_switch_day, switches, carried_tokens)


def compare(inputs, calls_per_day=CALLS_PER_RECORDED_DAY, window=WINDOW):
    measured = inputs['measurements']
    turns = measured['front_turns']
    cabin = ceil_div(measured['cabin_tokens_total'], turns)
    full_tools = ceil_div(measured['tool_tokens_total'], turns)
    short_tools = ceil_div(measured['tool_tokens_with_short_history_total'], turns)
    room = window - OTHER_RESERVE - measured['latest_cabin_tokens_max'] - measured['fixed_setup_tokens_max']
    full = calls_per_day * (cabin + full_tools)
    short = calls_per_day * (cabin + short_tools)
    modes = {'full': (full, full), 'short_at_switch': (full, short),
             'speech_at_switch': (full, 0), 'immediate_short': (short, short)}

    histories = inputs['histories']
    if len(histories) != 50 or sum(map(len, histories)) != 2431:
        raise ValueError('The input should have 50 histories and 2,431 recorded days.')

    totals = {key: [] for key in modes}
    for history in histories:
        days = history * REPEATS
        rows = {key: replay(days, room, *amounts) for key, amounts in modes.items()}
        if not rows['full'].first_switch_day == rows['short_at_switch'].first_switch_day == rows['speech_at_switch'].first_switch_day:
            raise ValueError('Switch-only policies must preserve the first switch day.')
        for key, row in rows.items():
            totals[key].append(row)
    return room, totals


def medians(rows):
    return Result(*(median(values) for values in zip(*rows)))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--turns', type=int, default=CALLS_PER_RECORDED_DAY, help='front turns per recorded day')
    parser.add_argument('--window-k', type=int, choices=(64,128,256,512,1024), default=WINDOW//1024)
    args=parser.parse_args()
    if args.turns < 0:
        parser.error('--turns must be nonnegative')
    path = Path(__file__).with_name('token-counts.json')
    inputs = json.loads(path.read_text(encoding='utf-8'))
    try:
        history_room, results = compare(inputs,args.turns,args.window_k*1024)
    except ValueError as error:
        parser.error(str(error))
    obtained = {key: medians(rows) for key, rows in results.items()}
    expected = {'full': (51, 25, 1780651), 'short_at_switch': (51, 23, 1193196),
                'speech_at_switch': (51, 20, 552270.5), 'immediate_short': (70, 18, 1309724)}
    if args.turns != CALLS_PER_RECORDED_DAY or args.window_k*1024 != WINDOW:
        print(f'Alternative assumptions: {args.turns} turns/day, {args.window_k}k window.')
    elif obtained != expected:
        raise SystemExit(f'Unexpected medians: {obtained}')
    print(f'History capacity: {history_room:,} tokens')
    print(f'{"Policy":<20} {"First switch day":>16} {"Switches":>9} {"Repeated tokens":>16}')
    for key, row in obtained.items():
        print(f'{key:<20} {row.first_switch_day:16,.1f} {row.switches:9,.1f} {row.carried_tokens:16,.1f}')

    full_results = results['full']
    short_results = results['short_at_switch']
    fewer = [full.switches - short.switches for full, short in zip(full_results, short_results)]
    baseline = sum(row.carried_tokens for row in full_results)
    saved = 1 - sum(row.carried_tokens for row in short_results) / baseline if baseline else 0
    print(f'Shorten at switch: {min(fewer)} to {max(fewer)} fewer switches, {saved:.1%} fewer repeated tokens in total.')


if __name__ == '__main__':
    main()

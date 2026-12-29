"""Recount the 32 front turns. No external history snapshot is used here."""
import argparse
import json
from pathlib import Path
from recount import HERE, checked, load_encoder


def run(encode):
    samples = json.loads((HERE / 'cabin-samples.json').read_text(encoding='utf-8'))
    expected = json.loads((HERE / 'token-counts.json').read_text(encoding='utf-8'))['measurements']

    def size(value):
        return len(encode(json.dumps(value, ensure_ascii=False, separators=(',', ':'))))

    rows = []
    by_history = history_calls = total = calls = 0
    for number, sample in enumerate(samples['turns'], 1):
        config = samples['setups'][sample['config']]
        cabin = size({'当前座舱': sample['cabin']})
        fixed = len(encode(config['instructions'])) + size(config['tools'])
        full = short = 0
        for call in sample['calls']:
            calls += 1
            receipt = call['result']
            overhead = size({'name': call['name'], 'args': call['args']})
            full += overhead + size(receipt)
            total += size(receipt)
            minimal = receipt
            if call['name'] == 'read_history':
                by_history += size(receipt)
                history_calls += overhead
                lines = receipt.get('rows')
                minimal = {'ok': receipt.get('ok') is True, 'rowCount': len(lines) if isinstance(lines, list) else 0}
            short += overhead + size(minimal)
        row = dict(cabin=cabin, fixed=fixed, toolTokens=full, toolTokensWithoutHistoryBody=short)
        checked(sample['tokens'] == row, f'Unexpected token costs in turn {number}.')
        rows.append(row)
    results = dict(front_turns=len(rows), cabin_tokens_total=sum(r['cabin'] for r in rows),
                   tool_tokens_total=sum(r['toolTokens'] for r in rows),
                   tool_tokens_with_short_history_total=sum(r['toolTokensWithoutHistoryBody'] for r in rows),
                   latest_cabin_tokens_max=max(r['cabin'] for r in rows),
                   fixed_setup_tokens_max=max(r['fixed'] for r in rows))
    checked(results == expected, 'The cabin measurement totals differ.')
    print(f"Verified {len(rows)} turns, {calls} tools. History reads account for {by_history}/{total} receipt tokens.")
    print(f"With tool names and arguments: {by_history+history_calls}/{results['tool_tokens_total']} tokens.")
    print(json.dumps(results, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bpe-file', type=Path)
    run(load_encoder(parser.parse_args().bpe_file))

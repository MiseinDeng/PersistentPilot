"""Recompute capacity and source availability using local snapshots. No LLM."""
from argparse import ArgumentParser
from collections import defaultdict
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os

import methods as m


FILES = {
    'Medium': (33511525, '486fbc130a5c8781a2af27ffa508a1d7855245137aa449c193ac4d29c45634e7'),
    'Long': (106535674, 'dfdbed570b402b7b8c17e0d7808fc6f3ae7a53b6144f18feb16bbdd3f55cb0c9')
}
VOCAB_DIGEST = '446a9538cb6c348e3516120d7c08b09f57c36495e2acfffe59a5bf8b0cfb1a2d'
CACHE_NAME = 'fb374d419588a4632f3f557e76b4b70aebbca790'


def encoding(vocab):
    if version('tiktoken') != '0.9.0':
        raise RuntimeError('Use tiktoken 0.9.0 to reproduce the archived token counts.')
    import tiktoken
    raw = vocab.read_bytes()
    if sha256(raw).hexdigest() != VOCAB_DIGEST:
        raise ValueError('Unexpected o200k_base vocabulary.')
    before = os.environ.get('TIKTOKEN_CACHE_DIR')
    try:
        with TemporaryDirectory() as temp:
            (Path(temp) / CACHE_NAME).write_bytes(raw)
            os.environ['TIKTOKEN_CACHE_DIR'] = temp
            return tiktoken.get_encoding('o200k_base')
    finally:
        if before is None:
            os.environ.pop('TIKTOKEN_CACHE_DIR', None)
        else:
            os.environ['TIKTOKEN_CACHE_DIR'] = before


def data(root, name):
    path = root / f'HaluMem-{name}.jsonl'
    if (path.stat().st_size, sha256(path.read_bytes()).hexdigest()) != FILES[name]:
        raise ValueError(f'Unexpected {name} snapshot.')
    with path.open(encoding='utf-8-sig') as stream:
        for line in stream:
            if line.strip():
                yield json.loads(line)


def annotated_sizes(med, enc):
    out = {f: [] for f in m.FORMS[1:]}
    for i, s in enumerate(med, 1):
        lengths = {f: [] for f in out}
        for j, item in enumerate(s['memory_points'], 1):
            for name, text in zip(out, m.render(item, s['start_time'], i, j), strict=True):
                lengths[name].append(len(enc.encode_ordinary(text)))
        for name in out:
            out[name].append(lengths[name])
    return {'sizes': out}


def schedules(user, sizes, clock):
    ids = list(range(len(user['Long']['ends'])))
    ranked = sorted(ids, key=lambda i: (clock['Long']['ranges'][i][0], i))
    scans = []
    counts = {}
    for rank in (ids, ranked):
        idx = {s + 1: p + 1 for p, s in enumerate(rank)}
        for reserve in (8192, 0):
            for form in m.FORMS:
                raw, book, common = m.sizes(user, sizes, 'Long', form)
                r, b = [raw[i] for i in rank], [book[i] for i in rank]
                cuts, error = m.walk(r, b, 262144 - reserve)
                assert error is None
                assert (cuts, error) == m.stream(r, b, 262144 - reserve)
                scans.append(([idx[i] for i in common], cuts))
                if rank is ids and reserve == 8192:
                    counts[form] = len(cuts)
    return scans, counts


def stable_cases(user, med, scans, pair_runs):
    links = defaultdict(list)
    for old, new, update, _ in user['links']:
        links[new, update].append(old)
    cases = {}
    for (new, update), sources in links.items():
        original = med[new-1]['memory_points'][update-1]['original_memories']
        if len(original) != len(sources):
            continue
        states = set()
        # Is the entire source segment available before, upon and after admitting the new one?
        for mapping, cuts in scans:
            target = mapping[new-1]
            refs = [mapping[i-1] for i in sources]
            assert max(refs) < target
            for pos in (target-1, target):
                cut = max((x['cut'] for x in cuts if x['through'] < pos), default=0)
                states.add('gone' if cut >= max(refs) else 'present' if cut < min(refs) else 'mixed')
        for _, mapping, cuts, ends in pair_runs:
            target = mapping[new-1]
            refs = [mapping[i-1] for i in sources]
            first = min(refs)
            lo = ends[first-2] if first > 1 else 0
            hi = ends[max(refs)-1]
            for pos in (ends[target-2], ends[target-2]+1, ends[target-1]):
                cut = max((x['prepared'] for x in cuts if x['through'] < pos), default=0)
                states.add('gone' if cut >= hi else 'present' if cut <= lo else 'mixed')
        if len(states) == 1 and 'mixed' not in states:
            cases[new, update] = states.pop()
    return cases


def run(medium, long, enc):
    by_id = {r['uuid']: r['sessions'] for r in long}
    counted = {k: 0 for k in m.FORMS}
    rows = {k: [] for k in m.CAPS}
    marks = {k: {} for k in m.CAPS}
    pairs = links = gone = 0
    for uid, person in enumerate(medium, 1):
        med = person['sessions']
        big = by_id.pop(person['uuid'])
        common, bad, comparable = m.matching(med, big)
        if bad:
            continue
        _, edges = m.relations(med, bad)
        user = {'id': uid, 'common': [i+1 for i in common], 'links': edges,
                'Medium': m.lengths(med, enc), 'Long': m.lengths(big, enc)}
        assert not m.timeline(user['Medium']['pairs'], 262144)
        assert comparable['sameMessageTimes'] == 2 * comparable['basePairs']
        pairs += comparable['basePairs']
        links += len(edges)
        offset = m.seconds(med[0]['start_time'])
        times = [[m.seconds(s['start_time'])-offset, m.seconds(s['end_time'])-offset] for s in big]
        clock = {'Long': {'ranges': times}}
        sizes = annotated_sizes(med, enc)
        scans, costs = schedules(user, sizes, clock)
        for form in counted:
            counted[form] += costs[form]
        pair_runs = list(m.pair_schedules(user, clock))
        _, mapping, cuts, ends = pair_runs[0]
        for old, new, _, _ in edges:
            before = ends[mapping[new-1]-2]
            cut = max((x['prepared'] for x in cuts if x['through'] < before), default=0)
            gone += cut >= ends[mapping[old-1]-1]
        cases = stable_cases(user, med, scans, pair_runs)
        for cap in m.CAPS:
            result, marks[cap][uid] = m.replay(user, sizes, clock, cases, cap)
            rows[cap].extend(result)
    assert not by_id and len(marks[1024]) == 19
    assert (pairs, links, gone) == (28347, 874, 485)
    assert counted == dict(none=95, brief=98, dated=112, reference=114)
    expected = json.loads(Path(__file__).with_name('expected.json').read_text(encoding='utf8'))
    print('Matched pairs, exact links, earlier sources out of window', pairs, links, gone)
    print('Switches across 19 histories', counted)
    for cap in m.CAPS:
        result = m.details(rows[cap], marks[cap])
        archived = expected[str(cap)]
        for name, original in archived['aggregate'].items():
            assert result[name] == original, (name, result[name])
        payload = json.dumps(rows[cap], ensure_ascii=False, sort_keys=True, separators=(',', ':'))
        assert sha256(payload.encode()).hexdigest() == archived['outcomes_sha256']
        print(cap, result['gone'], result['present'], 'verified', len(rows[cap]), 'updates')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Use Python without -O so verification assertions are active.')
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, help='Local directory with Medium and Long JSONL files')
    parser.add_argument('--vocab', type=Path, help='Local o200k_base.tiktoken file')
    args = parser.parse_args()
    m.check_retirement()
    if args.data and args.vocab:
        run(data(args.data, 'Medium'), data(args.data, 'Long'), encoding(args.vocab))
    elif args.data or args.vocab:
        parser.error('Supply both --data and --vocab.')
    else:
        print('Toy retirement check only. To reproduce published counts supply --data and --vocab.')

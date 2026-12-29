"""Recount the pinned VehicleMemBench history snapshot using local files only."""

import argparse
from base64 import b64decode
from hashlib import sha256
from importlib.metadata import PackageNotFoundError, version
from itertools import chain, zip_longest
import json
import os
from pathlib import Path
import re
import tempfile
from unittest.mock import patch


HERE = Path(__file__).resolve().parent
REVISION = 'b59b39de02137ea73f8328b7f0ac9a3a7bb2ed81'
TOKENIZER = 'o200k_base'
TIKTOKEN = '0.9.0'
CACHE_NAME = 'fb374d419588a4632f3f557e76b4b70aebbca790'
BOOK_DIGEST = '446a9538cb6c348e3516120d7c08b09f57c36495e2acfffe59a5bf8b0cfb1a2d'
DATE_HEADER = re.compile(r'\[(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}\]')


def checked(condition, error):
    if not condition:
        raise ValueError(error)


def split_days(history):
    """Preserve line endings and attach any leading blank lines to day one."""
    dates, chunks, leading = [], [], []
    for line in history.splitlines(keepends=True):
        match = DATE_HEADER.match(line)
        if match:
            day = match[1]
            if not dates or day != dates[-1]:
                checked(not dates or dates[-1] < day, 'Date groups must occur once in ascending order.')
                dates.append(day)
                chunks.append(leading if not chunks else [])
        if chunks:
            chunks[-1].append(line)
        else:
            checked(not line.strip(), 'Encountered text before the first timestamp.')
            leading.append(line)
    checked(bool(chunks), 'History has no timestamped days.')
    result = [''.join(chunk) for chunk in chunks]
    checked(''.join(result) == history, 'Day splitting changed the original text.')
    return result


def count_days(history, encode):
    pieces = [encode(chunk) for chunk in split_days(history)]
    full = encode(history)
    missed = object()
    checked(all(a == b for a, b in zip_longest(full, chain.from_iterable(pieces), fillvalue=missed)),
            'Independent day tokenization differs from the full token sequence.')
    return [len(seq) for seq in pieces]


def select_local_ranks(explicit):
    if explicit is not None:
        checked(explicit.is_file(), 'The supplied local BPE file is unavailable.')
        return explicit
    cache_roots = [Path(os.environ[key]) for key in ('TIKTOKEN_CACHE_DIR', 'DATA_GYM_CACHE_DIR')
                   if os.environ.get(key)]
    cache_roots.append(Path(tempfile.gettempdir()) / 'data-gym-cache')
    cache_roots.append(Path.home() / 'AppData' / 'Local' / 'Temp' / 'data-gym-cache')
    for root in cache_roots:
        candidate = root / CACHE_NAME
        if candidate.is_file():
            return candidate
    raise ValueError('No local o200k_base rank file found. Pass a locally available copy with --bpe-file.')


def load_encoder(explicit):
    try:
        installed = version('tiktoken')
    except PackageNotFoundError as exc:
        raise ValueError('Recounting requires tiktoken 0.9.0 in the current Python environment.') from exc
    checked(installed == TIKTOKEN, f'Recounting requires tiktoken {TIKTOKEN}. Installed version: {installed}.')
    from tiktoken import Encoding
    from tiktoken_ext.openai_public import o200k_base

    rank_data = select_local_ranks(explicit).read_bytes()
    checked(sha256(rank_data).hexdigest() == BOOK_DIGEST, 'The BPE file does not match the pinned o200k_base ranks.')
    ranks = {b64decode(token): int(rank) for token, rank in map(bytes.split, rank_data.splitlines())}
    # Supply the verified ranks directly. The library loader never receives a URL.
    with patch('tiktoken_ext.openai_public.load_tiktoken_bpe', return_value=ranks):
        return Encoding(**o200k_base()).encode_ordinary


def load_inputs():
    counts = json.loads((HERE / 'token-counts.json').read_text(encoding='utf-8'))
    manifest = json.loads((HERE / 'history-digests.json').read_text(encoding='utf-8'))
    source = counts['source']
    checked(source['name'] == 'VehicleMemBench' and source['revision'] == manifest['revision'] == REVISION,
            'Reference dataset revision mismatch.')
    checked(source['tokenizer'] == TOKENIZER and source['tiktoken'] == TIKTOKEN,
            'Reference tokenizer version mismatch.')
    histories, fingerprints = counts['histories'], manifest['histories']
    checked(len(histories) == len(fingerprints) == 50 and sum(map(len, histories)) == 2431,
            'Expected 50 histories and 2,431 recorded days.')
    for number, (days, fingerprint) in enumerate(zip(histories, fingerprints, strict=True), 1):
        checked(days and all(type(n) is int and n > 0 for n in days), f'Invalid counts for history {number}.')
        checked(fingerprint['history'] == number and type(fingerprint['bytes']) is int and
                0 < fingerprint['bytes'] < 4_000_000 and bool(re.fullmatch('[0-9a-f]{64}', fingerprint['sha256'])),
                f'Invalid fingerprint for history {number}.')
    return histories, fingerprints


def history_dir(data):
    checked(data.is_dir(), 'The supplied dataset location is unavailable.')
    nested = data / 'history'
    directory = nested if nested.is_dir() else data
    missing = [i for i in range(1, 51) if not (directory / f'history_{i}.txt').is_file()]
    checked(not missing, 'Missing input histories: ' + ', '.join(map(str, missing)))
    return directory


def compare_days(found, expected):
    checked(len(found) == len(expected), f'Expected {len(expected)} recorded days, found {len(found)}.')
    for day, (got, want) in enumerate(zip(found, expected, strict=True), 1):
        checked(got == want, f'Day {day}: expected {want} tokens, found {got}.')


def verify_sources(data, references, manifest, encode):
    total = 0
    for expected, fingerprint in zip(references, manifest, strict=True):
        number, nbytes = fingerprint['history'], fingerprint['bytes']
        file = data / f'history_{number}.txt'
        try:
            with file.open('rb') as stream:
                raw = stream.read(nbytes + 1)
            checked(len(raw) == nbytes and sha256(raw).hexdigest() == fingerprint['sha256'],
                    'Source bytes differ from the pinned snapshot.')
            compare_days(count_days(raw.decode('utf-8-sig'), encode), expected)
        except UnicodeError as exc:
            raise ValueError(f'History {number}: invalid UTF-8.') from exc
        except OSError as exc:
            raise ValueError(f'History {number}: source file could not be read.') from exc
        except ValueError as exc:
            raise ValueError(f'History {number}: {exc}') from exc
        total += len(expected)
    return total


def self_test(explicit):
    first = '\r\n[2025-01-02 08:00] Driver: Sandbox fixture.\r\ncontinued here\r\n'
    second = '[2025-01-04 09:30] Assistant: Another fixture.\r\n'
    text = first + second
    checked(split_days(text) == [first, second], 'Day partition test failed.')
    compare_days(count_days(text, list), [len(first), len(second)])
    for bad in ('ordinary text', 'unexpected prefix\n' + text, text + first):
        try:
            split_days(bad)
        except ValueError:
            continue
        raise ValueError('Malformed history was not rejected by the self-test.')
    try:
        compare_days([1, 3], [1, 2])
    except ValueError:
        pass
    else:
        raise ValueError('Mismatched count was not rejected by the self-test.')
    if explicit is not None:
        real = count_days(text, load_encoder(explicit))
        checked(real == [21, 17], 'Unexpected count for the tokenizer self-test fixture.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--data', type=Path, metavar='DIRECTORY', help='local dataset snapshot or its history directory')
    mode.add_argument('--self-test', action='store_true', help='validate the references and exercise synthetic text')
    parser.add_argument('--bpe-file', type=Path, metavar='FILE', help='local o200k_base rank file')
    args = parser.parse_args()
    try:
        references, manifest = load_inputs()
        if args.self_test:
            self_test(args.bpe_file)
            suffix = ' and the pinned tokenizer' if args.bpe_file else ''
            print(f'Self-test passed using synthetic dialogue{suffix}. Reference: 50 histories, 2,431 days.')
        else:
            data = history_dir(args.data)
            total = verify_sources(data, references, manifest, load_encoder(args.bpe_file))
            print(f'Verified {len(references)} source files and {total:,} daily token counts against the published reference.')
    except (ValueError, KeyError, TypeError, OSError) as exc:
        parser.exit(1, f'Recount failed: {exc}\n' if not isinstance(exc, OSError) else 'Recount failed: a required local input is unavailable.\n')


if __name__ == '__main__':
    main()

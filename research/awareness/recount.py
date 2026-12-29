"""Recount the original awareness requests using a local o200k_base tokenizer."""
import argparse
import json
from pathlib import Path
import runpy
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bpe-file', type=Path, help='Path to the local o200k_base rank file')
    args = parser.parse_args()
    here = Path(__file__).resolve().parent
    root = here.parents[1]
    local = runpy.run_path(str(here.parent / 'capacity' / 'recount.py'))
    encode = local['load_encoder'](args.bpe_file)
    # Pass UTF-8 bytes directly, including on shells that would recode a text pipeline.
    raw = subprocess.check_output([
        'node', '--permission', '--allow-fs-read=' + str(root),
        str(here / 'replay.cjs'), '--token-inputs'
    ], cwd=root)
    rows = json.loads(raw.decode('utf-8'))
    if len(rows) != 235:
        raise ValueError('Expected 235 measured texts')
    for i, row in enumerate(rows, 1):
        if len(encode(row['text'])) != row['tokens']:
            raise ValueError(f'Token count mismatch at row {i}')
    print(f'Verified {len(rows)} token counts with local o200k_base.')


if __name__ == '__main__':
    main()

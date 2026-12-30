"""Optional offline cross-check of row and page sizes using an existing vocabulary."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
CACHE_KEY = "fb374d419588a4632f3f557e76b4b70aebbca790"


def recount(cache):
    expected = json.loads((HERE / "data" / "tokens.json").read_text(encoding="utf-8"))
    file = cache / CACHE_KEY
    if not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest() != expected["vocabulary"]:
        raise SystemExit("Supply an existing o200k_base cache via --cache. No download attempted.")
    os.environ["TIKTOKEN_CACHE_DIR"] = str(cache.resolve())
    import tiktoken

    table = tiktoken.get_encoding(expected["encoding"])
    replay = json.loads(subprocess.check_output([
        "node", "--permission", "--allow-fs-read=" + str(HERE.parent),
        str(HERE / "replay.cjs"), "--recount"
    ]))
    rows = replay["rows"]
    if set(rows) != set(expected["clocks"]):
        raise ValueError("Timeline mismatch")
    for key, lines in rows.items():
        text = "".join(lines)
        costs = [len(table.encode_ordinary(line)) for line in lines]
        actual = {"sha256": hashlib.sha256(text.encode()).hexdigest(), "tokens": costs}
        if actual != expected["clocks"][key] or len(table.encode_ordinary(text)) != sum(costs):
            raise ValueError(key)
    pages = set()
    for key, ids, count in replay["pages"]:
        text = "".join(rows[key][i - 1] for i in ids)
        if len(table.encode_ordinary(text)) != count:
            raise ValueError((key, ids, count))
        pages.add((key, tuple(ids)))
    print(f"Verified {len(rows)} timelines and {len(pages)} distinct pages using {table.name}.")


if __name__ == "__main__":
    default = Path(os.environ.get("TIKTOKEN_CACHE_DIR", Path(tempfile.gettempdir()) / "data-gym-cache"))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=default, help="existing tiktoken cache directory")
    recount(parser.parse_args().cache)

# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy==2.2.6", "safetensors==0.5.3"]
# ///
"""Optional maintainer tool. The checked-in files are embedded by Rust.

Run with uv run src-tauri/model/prepare.py to reproduce the local model.
No code from the model repository is executed.
"""

from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from safetensors.numpy import load, save_file

TARGET = Path(__file__).resolve().parent
REPO = "minishlab/potion-base-8M"
REVISION = "bf8b056651a2c21b8d2565580b8569da283cab23"


def download(name: str, digest: str) -> bytes:
    url = f"https://huggingface.co/{REPO}/resolve/{REVISION}/{name}"
    with urlopen(url, timeout=90) as response:
        data = response.read()
    if sha256(data).hexdigest() != digest:
        raise ValueError(f"Unexpected checksum for {name}")
    return data


def prepare():
    tokenizer = download(
        "tokenizer.json", "e67e803f624fb4d67dea1c730d06e1067e1b14d830e2c2202569e3ef0f70bb50"
    )
    config = download(
        "config.json", "2a6ac0e9aaa356a68a5688070db78fc3a464fefe85d2f06a1905ce3718687553"
    )
    model = download(
        "model.safetensors", "f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2"
    )
    rows = load(model)["embeddings"]
    # Model2Vec multiplies each token's vector by its weight before pooling.
    # Store one int8 vector plus a float scale per row for the portable build.
    scales = np.abs(rows).max(axis=1) / 127
    scales[scales == 0] = 1
    values = np.rint(rows / scales[:, None]).clip(-127, 127).astype(np.int8)
    save_file({"embeddings": values, "weights": scales}, TARGET / "potion-int8.safetensors")
    (TARGET / "config.json").write_bytes(config)
    (TARGET / "tokenizer.json").write_bytes(tokenizer)


if __name__ == "__main__":
    prepare()

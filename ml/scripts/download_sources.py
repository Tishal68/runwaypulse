"""Download helper for verified public airside & FOD datasets.

Does NOT fabricate data or claim unverified download URLs.
Currently integrates the official FOD-A repository (University of Nebraska Omaha):
  https://github.com/FOD-UNOmaha/FOD-data
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

FOD_A_REPO = "https://github.com/FOD-UNOmaha/FOD-data.git"


def clone_fod_a(target_dir: Path) -> None:
    if not shutil.which("git"):
        raise RuntimeError("git is required to clone FOD-A.")
    dest = target_dir / "fod-a-raw"
    if dest.exists():
        print(f"[skip] {dest} already exists.")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"[clone] {FOD_A_REPO} -> {dest}")
    subprocess.run(["git", "clone", "--depth", "1", FOD_A_REPO, str(dest)], check=True)
    print("[done] Follow instructions in fod-a-raw/README.md for image archives, then run ingest_and_convert.py.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch verified public airside dataset sources")
    parser.add_argument("--out", type=Path, default=Path("ml/datasets/raw"), help="Output directory")
    parser.add_argument("--source", choices=["fod-a"], default="fod-a")
    args = parser.parse_args()

    if args.source == "fod-a":
        clone_fod_a(args.out)

    print(
        "\nNext steps for full 6-class coverage (day/night/rain/aircraft/vehicles/birds/FOD):\n"
        "  1. Add your recorded airside camera frames (tagged with camera_id + date + lighting + weather)\n"
        "     under ml/datasets/raw/airside_custom/{images,annotations}.\n"
        "  2. Run: python ml/scripts/ingest_and_convert.py --voc-dir <path> --out ml/datasets/staging\n"
        "  3. Run: python ml/scripts/validate_dataset.py --data ml/datasets/staging\n"
        "  4. Run: python ml/scripts/split_dataset.py --src ml/datasets/staging --out ml/datasets/runwaypulse_v1\n"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

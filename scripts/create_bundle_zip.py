#!/usr/bin/env python3
"""
Fast production ZIP bundler for PodFinch orders.
Uses ZIP_DEFLATED for text/json manifests and ZIP_STORED for large/already-compressed media (.tif, .pdf, .png, .jpg)
so multi-hundred-MB TIFF bundles package quickly without spiking RAM or CPU.
"""

from __future__ import annotations
import argparse
import json
import re
import zipfile
from pathlib import Path

STORED_EXTS = {".tif", ".tiff", ".pdf", ".png", ".jpg", ".jpeg", ".webp"}


def create_bundle(manifest_path: Path, out_zip_path: Path) -> dict:
    entries = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
    out_zip_path.parent.mkdir(parents=True, exist_ok=True)

    file_count = 0
    with zipfile.ZipFile(out_zip_path, mode="w", allowZip64=True) as zf:
        for order_entry in entries:
            raw_folder = str(order_entry.get("folder_name", "order"))
            folder = re.sub(r"[^A-Za-z0-9_-]", "_", raw_folder)[:64] or "order"
            manifest_text = str(order_entry.get("manifest_text", ""))
            if manifest_text:
                zf.writestr(
                    f"{folder}/manifest.txt",
                    manifest_text.encode("utf-8"),
                    compress_type=zipfile.ZIP_DEFLATED,
                )
                file_count += 1

            for file_item in order_entry.get("files", []):
                src = Path(str(file_item["src_path"]))
                arc_name = Path(str(file_item["arc_name"])).name
                if not arc_name or arc_name in (".", ".."):
                    continue
                if not src.exists() or not src.is_file():
                    continue
                comp = (
                    zipfile.ZIP_STORED
                    if src.suffix.lower() in STORED_EXTS
                    else zipfile.ZIP_DEFLATED
                )
                zf.write(src, arcname=f"{folder}/{arc_name}", compress_type=comp)
                file_count += 1

    size_mb = round(out_zip_path.stat().st_size / (1024 * 1024), 2)
    return {
        "ok": True,
        "zip_path": str(out_zip_path),
        "file_count": file_count,
        "size_mb": size_mb,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Create PodFinch production ZIP bundle")
    parser.add_argument("--manifest", required=True, help="Path to JSON manifest file")
    parser.add_argument("--out-zip", required=True, help="Destination .zip file path")
    args = parser.parse_args()

    res = create_bundle(Path(args.manifest), Path(args.out_zip))
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()

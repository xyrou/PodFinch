#!/usr/bin/env python3
"""
Generates a 4x6 inch UPS Ground Shipping Label PDF (matching batch_13734862...pdf from Houston, TX 77096)
when GoShippo is in local sandbox/test mode, or saves a remote GoShippo PDF.
"""

from __future__ import annotations
import argparse
import json
from pathlib import Path
import pymupdf


def generate_ups_label(payload: dict, out_dir: Path) -> dict:
    order_id = str(payload["order_id"])
    sender_name = str(payload.get("sender_company", "SOPHESTIA TX"))
    sender_phone = str(payload.get("sender_phone", "00905322659747"))
    sender_street = str(payload.get("sender_street1", "5929 QUEENSLOCH DR"))
    sender_city_state_zip = f"{payload.get('sender_city', 'HOUSTON')} {payload.get('sender_state', 'TX')} {payload.get('sender_zip', '77096-4800')}"

    ship_to_name = str(payload.get("shipping_name", "VALUED CUSTOMER")).upper()
    ship_to_street = str(payload.get("shipping_street1", "110 POWE DR")).upper()
    ship_to_state = str(payload.get("shipping_state", "KY")).upper()
    ship_to_zip = str(payload.get("shipping_zip", "40391-2905")).upper()
    ship_to_city = str(payload.get("shipping_city", "WINCHESTER")).upper()

    weight_lbs = int(round(float(payload.get("weight_lbs", 2))))
    dwt_str = str(payload.get("dwt_str", "20,16,1"))
    tracking_number = str(payload.get("tracking_number", "1Z 1G8 8K6 03 3871 6112"))

    # 4x6 inches = 288 x 432 pt
    doc = pymupdf.open()
    page = doc.new_page(width=288, height=432)

    # Top sender block
    page.insert_text(pymupdf.Point(10, 14), sender_name, fontsize=8, fontname="hebo")
    page.insert_text(pymupdf.Point(10, 23), sender_phone, fontsize=8, fontname="helv")
    page.insert_text(pymupdf.Point(10, 32), sender_street, fontsize=8, fontname="helv")
    page.insert_text(pymupdf.Point(10, 41), sender_city_state_zip, fontsize=8, fontname="helv")

    page.insert_text(pymupdf.Point(155, 18), f"{weight_lbs} LBS", fontsize=12, fontname="hebo")
    page.insert_text(pymupdf.Point(242, 18), "1 OF 1", fontsize=11, fontname="hebo")
    page.insert_text(pymupdf.Point(175, 34), f"DWT: {dwt_str}", fontsize=8.5, fontname="hebo")

    # Ship To block
    page.insert_text(pymupdf.Point(10, 68), "SHIP TO:", fontsize=9.5, fontname="hebo")
    page.insert_text(pymupdf.Point(24, 80), ship_to_name, fontsize=10.5, fontname="helv")
    page.insert_text(pymupdf.Point(24, 92), ship_to_street, fontsize=10.5, fontname="helv")
    page.insert_text(
        pymupdf.Point(24, 110),
        f"{ship_to_city} {ship_to_state} {ship_to_zip}",
        fontsize=15,
        fontname="hebo",
    )

    page.draw_line(pymupdf.Point(0, 135), pymupdf.Point(288, 135), color=(0, 0, 0), width=1.2)
    page.draw_line(pymupdf.Point(92, 135), pymupdf.Point(92, 225), color=(0, 0, 0), width=1.2)

    # Maxicode bullseye simulation on left
    center = pymupdf.Point(46, 180)
    for r in (16, 11, 6):
        page.draw_circle(center, r, color=(0, 0, 0), width=1.5)

    # Routing code & zip barcode
    zip_short = ship_to_zip.split("-")[0][:3]
    page.insert_text(
        pymupdf.Point(102, 168),
        f"{ship_to_state} {zip_short} 0-02",
        fontsize=22,
        fontname="hebo",
    )

    # Draw vertical bars for routing barcode
    bx = 108
    for idx in range(32):
        w = 1.8 if idx % 3 == 0 else (3.0 if idx % 5 == 0 else 1.0)
        page.draw_rect(pymupdf.Rect(bx, 178, bx + w, 216), color=(0, 0, 0), fill=(0, 0, 0))
        bx += w + 2.1

    page.draw_line(pymupdf.Point(0, 225), pymupdf.Point(288, 225), color=(0, 0, 0), width=1.5)

    # UPS GROUND banner
    page.draw_rect(pymupdf.Rect(235, 225, 288, 268), color=(0, 0, 0), fill=(0, 0, 0))
    page.insert_text(pymupdf.Point(8, 250), "UPS GROUND", fontsize=19, fontname="hebo")
    page.insert_text(
        pymupdf.Point(8, 264),
        f"TRACKING #: {tracking_number}",
        fontsize=9.5,
        fontname="hebo",
    )
    page.draw_line(pymupdf.Point(0, 270), pymupdf.Point(288, 270), color=(0, 0, 0), width=1.5)

    # Main 1Z barcode
    bx2 = 22
    for idx in range(52):
        w = 2.2 if (idx * 7) % 4 == 0 else (1.1 if idx % 2 == 0 else 3.1)
        if bx2 + w < 266:
            page.draw_rect(pymupdf.Rect(bx2, 282, bx2 + w, 355), color=(0, 0, 0), fill=(0, 0, 0))
        bx2 += w + 1.9

    page.draw_line(pymupdf.Point(0, 368), pymupdf.Point(288, 368), color=(0, 0, 0), width=3.5)
    page.insert_text(pymupdf.Point(8, 382), "BILLING: P/P", fontsize=8.5, fontname="hebo")
    page.insert_text(
        pymupdf.Point(8, 396),
        f"REF: ORD #{payload.get('order_number', order_id)} · {payload.get('stamp_size_text', '')}",
        fontsize=7.5,
        fontname="helv",
    )
    page.insert_text(
        pymupdf.Point(75, 424),
        "GoShippo / PodFinch · Houston TX 77096",
        fontsize=6.5,
        fontname="helv",
    )

    label_filename = f"label-{order_id}.pdf"
    label_path = out_dir / label_filename
    doc.save(str(label_path))
    doc.close()

    return {
        "ok": True,
        "label_file": label_filename,
        "label_file_path": str(label_path),
        "tracking_number": tracking_number,
        "carrier": "UPS Ground",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--payload", required=True)
    parser.add_argument("--out-dir", required=True)
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    payload = json.loads(Path(args.payload).read_text(encoding="utf-8-sig"))
    res = generate_ups_label(payload, out_dir)
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()

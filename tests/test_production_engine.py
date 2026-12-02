import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import create_bundle_zip  # noqa: E402
import production_engine  # noqa: E402


class TestProductionEngineAndBundler(unittest.TestCase):
    def test_order_id_sanitization_and_prefix(self) -> None:
        self.assertEqual(
            production_engine.sanitize_order_id("../ORD 99$#"), "___ORD_99__"
        )
        self.assertEqual(
            production_engine.normalize_order_prefix("4233709160"), "ORD-4233709160"
        )
        self.assertEqual(
            production_engine.normalize_order_prefix("ORD-4233709160"),
            "ORD-4233709160",
        )

    def test_sticker_cutcontour_generation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            src = tmp_dir / "sticker_src.png"
            im = Image.new("RGBA", (600, 600), (0, 0, 0, 0))
            draw = ImageDraw.Draw(im)
            draw.ellipse((90, 90, 510, 510), fill=(255, 80, 30, 255))
            im.save(src, format="PNG")

            out_dir = tmp_dir / "out"
            out_dir.mkdir()
            res = production_engine.generate_sticker_or_poster_production(
                {
                    "order_id": "ORD-TEST-STICKER",
                    "product_type": "STICKER",
                    "master_path": str(src),
                    "design_slug": "sun-badge",
                    "width_in": 4.0,
                    "height_in": 4.0,
                    "full_res": False,
                },
                out_dir,
            )
            self.assertTrue(res["has_cut_contour"])
            self.assertGreater(res["node_count"], 10)
            self.assertTrue(Path(res["print_file_path"]).exists())

    def test_wood_sign_banner_overlay_and_revision(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            src = tmp_dir / "wood_master.png"
            im = Image.new("RGBA", (900, 600), (0, 0, 0, 0))
            draw = ImageDraw.Draw(im)
            draw.rounded_rectangle((60, 60, 840, 540), radius=40, fill=(24, 24, 24, 255))
            im.save(src, format="PNG")

            out_dir = tmp_dir / "out"
            out_dir.mkdir()
            res = production_engine.generate_wood_sign_production(
                {
                    "order_id": "ORD-TEST-WOOD",
                    "master_path": str(src),
                    "personalization_text": "OLIVER",
                    "width_in": 18.0,
                    "saturation_boost": 15,
                    "revision": "Rev02",
                    "render_name_banner": True,
                },
                out_dir,
            )
            self.assertEqual(res["artwork_mode"], "CUSTOM_TEXT_OVERLAY")
            self.assertEqual(res["revision"], "Rev02")
            self.assertTrue(res["has_cut_contour"])
            self.assertTrue(Path(res["print_file_path"]).exists())

    def test_zip_bundler_prevents_zip_slip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            sample_file = tmp_dir / "artwork.pdf"
            sample_file.write_bytes(b"%PDF-1.4\n%test\n")

            manifest = tmp_dir / "manifest.json"
            manifest.write_text(
                json.dumps(
                    [
                        {
                            "folder_name": "../../evil/order",
                            "manifest_text": "test manifest",
                            "files": [
                                {
                                    "src_path": str(sample_file),
                                    "arc_name": "../../etc/passwd",
                                }
                            ],
                        }
                    ]
                ),
                encoding="utf-8",
            )
            out_zip = tmp_dir / "bundle.zip"
            res = create_bundle_zip.create_bundle(manifest, out_zip)
            self.assertTrue(res["ok"])

            with zipfile.ZipFile(out_zip, "r") as zf:
                names = zf.namelist()
                self.assertTrue(len(names) >= 2)
                for name in names:
                    self.assertNotIn("..", name)
                    self.assertNotIn("\\", name)
                    self.assertFalse(name.startswith("/"))


if __name__ == "__main__":
    unittest.main()

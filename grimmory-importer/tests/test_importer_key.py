import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import grimmory_repair as repair


class ImporterKeyTests(unittest.TestCase):
    def test_missing_and_invalid_keys_do_not_fall_back_to_login(self):
        with tempfile.TemporaryDirectory() as folder:
            key = Path(folder) / "key"
            with patch.object(repair, "GRIMMORY_KEY_FILE", key):
                self.assertFalse(repair.config_status()["hasGrimmoryCredentials"])
                key.write_text("invalid")
                self.assertFalse(repair.config_status()["hasGrimmoryCredentials"])
                key.write_text("b" * 64 + "\n")
                self.assertTrue(repair.config_status()["hasGrimmoryCredentials"])
                self.assertNotIn("b" * 64, str(repair.config_status()))

    def test_key_only_goes_to_configured_api(self):
        with patch.object(repair._direct, "open") as send:
            with self.assertRaises(ValueError):
                repair._http_json("GET", "https://other.invalid/api/v1/books/1", token="a" * 64)
            send.assert_not_called()
            response = send.return_value.__enter__.return_value
            response.read.return_value = b'{"id":1}'
            response.headers = {"Content-Type": "application/json"}
            self.assertEqual(repair._fetch_book_detail("a" * 64, 1), {"id": 1})
            send.assert_called_once()
            self.assertEqual(send.call_args.args[0].get_header("Authorization"), "GrimmoryImporter " + "a" * 64)
            self.assertIsNone(repair._NoRedirect().redirect_request(None, None, 302, "", {}, "https://other.invalid/"))

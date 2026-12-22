import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import ASSESSMENT, allowed_ingress


@patch.dict(os.environ, GRIMMORY_GATEWAY_PEER="192.0.2.1", GRIMMORY_SERVER_PEER="192.0.2.2",
            GRIMMORY_GATEWAY_USER="owner")
class IngressTests(unittest.TestCase):
    def test_owner_requires_gateway(self):
        for verb in ("GET", "POST", "DELETE"):
            self.assertTrue(allowed_ingress("192.0.2.1", verb, "/api/status", "owner"))
            for user in (None, "", "other"):
                self.assertFalse(allowed_ingress("192.0.2.1", verb, "/", user))
            for peer in ("192.0.2.2", "192.0.2.3", "127.0.0.1"):
                self.assertFalse(allowed_ingress(peer, verb, "/", "owner"))

    def test_internal_post_is_separate(self):
        self.assertTrue(allowed_ingress("192.0.2.2", "POST", ASSESSMENT, None))
        self.assertFalse(allowed_ingress("192.0.2.2", "GET", ASSESSMENT, None))
        self.assertFalse(allowed_ingress("192.0.2.2", "POST", ASSESSMENT + "/more", None))
        self.assertFalse(allowed_ingress("192.0.2.1", "POST", ASSESSMENT, "owner"))

    def test_no_configuration_denies_access(self):
        with patch.dict(os.environ, clear=True):
            self.assertFalse(allowed_ingress("192.0.2.1", "GET", "/", None))
            self.assertFalse(allowed_ingress("192.0.2.2", "POST", ASSESSMENT, None))

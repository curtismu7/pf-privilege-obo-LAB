#!/usr/bin/env python3
"""Recorder input gates, run here without Playwright, Chrome, ffmpeg or a tenant."""
import ast
import json
import re
import unittest
from pathlib import Path

source = (Path(__file__).resolve().parent / "take.py").read_text()
function = next(node for node in ast.walk(ast.parse(source)) if isinstance(node, ast.FunctionDef) and node.name == "originals_hidden")
namespace = {"json": json, "re": re}
exec(ast.get_source_segment(source, function), namespace)
originals_hidden = namespace["originals_hidden"]
exchange = next(node for node in ast.walk(ast.parse(source)) if isinstance(node, ast.FunctionDef) and node.name == "exch_lines")

def run(shape, whoami=True):
    def frame(frame_id):
        params = [{"name": "Authorization", "value": "Bearer [hidden]"}]
        if shape == "actor":
            params.append({"name": "X-Actor-Token", "value": "Bearer [hidden]"})
        return {"id": frame_id, "request": {"params": params}}
    frames = [{"id": "exchange", "request": {"params": [{"name": "subject_token", "value": "[hidden]"}]}}, frame("door")]
    if whoami:
        frames.append(frame("whoami"))
    return {"shape": shape, "frames": frames}


class OriginalsHidden(unittest.TestCase):
    def test_recorder_uses_current_theme_control_and_preserves_scope_chip_spaces(self):
        self.assertIn('[data-testid=view-pop] [data-testid=view-theme-{THEME}]', source)
        self.assertIn('page.locator(\'[data-testid="nav-real"]:visible\').click()', source)
        self.assertEqual(source.count('select_option("#theme-select"'), 0)
        self.assertIn(".map((chip) => chip.textContent.trim()).join(' ')", source)
        self.assertIn("querySelector(':scope > ul.jform__chips')", source)

    def test_agent_does_not_require_an_absent_whoami(self):
        self.assertTrue(originals_hidden(run("agent", whoami=False)))
        exposed = run("agent", whoami=False)
        exposed["frames"][1]["request"]["params"][0]["value"] = "Bearer synthetic-not-hidden"
        self.assertFalse(originals_hidden(exposed))

    def test_gateway_and_actor_require_whoami_and_every_masked_credential(self):
        self.assertTrue(originals_hidden(run("gateway")))
        self.assertTrue(originals_hidden(run("actor")))
        self.assertFalse(originals_hidden(run("gateway", whoami=False)))
        exposed = run("actor")
        exposed["frames"][2]["request"]["params"][1]["value"] = "Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJhZ2VudCJ9.signature"
        self.assertFalse(originals_hidden(exposed))


if __name__ == "__main__":
    unittest.main()

"""Manual large animation round-trip. Not part of routine CI (needs several hundred MiB)."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import base64
import json
import os
from pathlib import Path
import random
import struct
from tempfile import TemporaryDirectory
from threading import Thread
import zlib

from playwright.sync_api import expect, sync_playwright

def chunk(name, payload):
    return struct.pack(">I", len(payload)) + name + payload + struct.pack(">I", zlib.crc32(name + payload))

def sheet():
    rng = random.Random(2026)
    w, h = 128 * 128, 128
    rgba = b"".join(b"\0" + rng.randbytes(w * 4) for _ in range(h))
    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) +
           chunk(b"IDAT", zlib.compress(rgba, level=1)) + chunk(b"IEND", b""))
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=root)) as host:
    art = sheet()
    pose = dict(count=128, sheet=art, activeLayer=0)
    # Bootstrap from a valid file below the old cap, then grow it in the actual editor.
    clip = dict(format="stackform", version=1, name="Dense test", width=128, height=128, **pose,
                animation=dict(selected=2, fps=8, frames=[pose, pose, None, pose, pose]))
    seed = Path(tmp) / "seed.stack.json"
    seed.write_text(json.dumps(clip))
    assert seed.stat().st_size < 60 * 1024**2
    Thread(target=host.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("STACKFORM_CHROMIUM"))
        page = browser.new_page(reduced_motion="reduce", accept_downloads=True)
        page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        page.route("https://fonts.gstatic.com/**", lambda route: route.abort())
        page.set_default_timeout(60000)
        page.goto(f"http://127.0.0.1:{host.server_port}/")
        page.wait_for_function("window.Stackform?.project != null")
        page.locator("#fileInput").set_input_files(seed)
        expect(page.get_by_role("button", name="Edit frame 5")).to_be_visible()
        for _ in range(3):
            page.locator("#frameDuplicate").click()
        expect(page.get_by_role("button", name="Edit frame 8")).to_be_visible()
        marker = "() => Array.from(Stackform.project.layers[0].slice(0, 64))"
        before = page.evaluate(marker)
        page.locator("#exportBtn").click()
        with page.expect_download() as downloaded:
            page.locator('[data-export="json"]').click()
        output = Path(tmp) / "exported.stack.json"
        downloaded.value.save_as(output)
        print(f"Actual editor export: {output.stat().st_size / 1024**2:.2f} MiB", flush=True)
        assert output.stat().st_size > 60 * 1024**2
        page.evaluate("window.beforeReopen = Stackform.project")
        page.locator("#fileInput").set_input_files(output)
        if os.environ.get("EXPECT_OLD_REJECTION") == "1":
            expect(page.get_by_text("That project file is too large.", exact=True)).to_be_visible()
        else:
            page.locator("#confirmOkBtn").click()
            page.wait_for_function("Stackform.project !== window.beforeReopen")
            expect(page.get_by_role("button", name="Edit frame 8")).to_be_visible()
            assert page.evaluate(marker) == before
            assert page.evaluate("Stackform.getState().animation.selected") == 5
        browser.close()
    host.shutdown()

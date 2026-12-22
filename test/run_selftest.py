"""Run the self-tests in the test build made by make_mod_test_build.py.

Every suite runs in its own headless browser with a new, temporary profile, so
no window opens and one suite can't affect another.

Usage:  python run_selftest.py [suite ...]
"""

import os
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ZEN = Path(__file__).resolve().parent / "build" / "app" / "zen.exe"
SUITES = ["switching", "closing", "panel", "entry", "failure"]
PARALLEL = 3
TIMEOUT = 60


def run(suite):
    with tempfile.TemporaryDirectory(
        prefix="split-view-pin-", ignore_cleanup_errors=True
    ) as folder:
        log = Path(folder) / "test.log"
        profile = Path(folder) / "profile"
        profile.mkdir()
        (profile / "user.js").write_text(
            'user_pref("zen.welcome-screen.seen", true);\n'
            'user_pref("ui.popup.disable_autohide", true);\n'
            'user_pref("browser.shell.checkDefaultBrowser", false);\n'
        )
        env = {
            **os.environ,
            "MOZ_HEADLESS": "1",
            "SPLIT_VIEW_PIN_SELFTEST": suite,
            "SPLIT_VIEW_PIN_LOG": str(log),
        }
        browser = subprocess.Popen(
            [str(ZEN), "-no-remote", "-wait-for-browser", "-profile", str(profile)],
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        text = ""
        end = time.monotonic() + TIMEOUT
        while time.monotonic() < end and "SELFTEST" not in text:
            time.sleep(0.3)
            if log.exists():
                text = log.read_text(encoding="utf-8", errors="replace")
        try:
            browser.wait(10)  # The test browser quits by itself.
        except subprocess.TimeoutExpired:
            subprocess.run(
                ["taskkill", "/PID", str(browser.pid), "/T", "/F"], capture_output=True
            )
        return suite, "SELFTEST PASSED" in text, text or "no log, did the browser start?"


def main():
    if not ZEN.exists():
        sys.exit("Test build not found. Run make_mod_test_build.py first.")
    suites = sys.argv[1:] or SUITES
    unknown = set(suites) - set(SUITES)
    if unknown:
        sys.exit(f"Unknown suite: {', '.join(unknown)}. Suites: {', '.join(SUITES)}")
    with ThreadPoolExecutor(PARALLEL) as pool:
        results = list(pool.map(run, suites))
    for suite, passed, text in results:
        print(f"{'PASSED' if passed else 'FAILED'}  {suite} ({text.count(' PASS ')} checks passed)")
        if not passed:
            print(text)
    sys.exit(not all(passed for _, passed, _ in results))


if __name__ == "__main__":
    main()

"""Make a clean, throwaway copy of the installed Zen that loads the Split View
Pin mod, to test it without Sine and without touching your real Zen.

The copy goes to zen-split-view-pin-mod/test/build. A minimal autoconfig loader
(test only) loads split-view-pin.uc.js and chrome.css straight from the mod
folder into every browser window, the same way Sine does. Edit the mod and just
restart the test browser to pick up changes.

Usage:  python make_mod_test_build.py [--zen "C:\\Program Files\\Zen Browser"]
Then:   run-mod-test.cmd, or run_selftest.py for the automatic tests
"""

import argparse
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MOD = HERE.parent
BUILD = HERE / "build"
APP = BUILD / "app"
PROFILE = BUILD / "profile"

CONFIG_PREFS = """pref("general.config.filename", "config.js");
pref("general.config.obscure_value", 0);
pref("general.config.sandbox_enabled", false);
"""

# The first line of config.js must be a comment.
CONFIG_JS = """// Split View Pin test loader (test build only, not part of the mod)
let SVP_LOG = %(log)s;
function svpLog(text) {
  try {
    const file = Components.classes["@mozilla.org/file/local;1"]
      .createInstance(Components.interfaces.nsIFile);
    file.initWithPath(SVP_LOG);
    const out = Components.classes["@mozilla.org/network/file-output-stream;1"]
      .createInstance(Components.interfaces.nsIFileOutputStream);
    out.init(file, 0x02 | 0x08 | 0x10, 0o644, 0); // write | create | append
    const line = new Date().toISOString() + " " + text + "\\n";
    out.write(line, line.length);
    out.close();
  } catch (e) {}
}
try {
  const Cc = Components.classes;
  const Ci = Components.interfaces;
  const Services =
    globalThis.Services ||
    ChromeUtils.importESModule("resource://gre/modules/Services.sys.mjs").Services;
  // Set by run_selftest.py.
  SVP_LOG = Services.env.get("SPLIT_VIEW_PIN_LOG") || SVP_LOG;
  const suite = Services.env.get("SPLIT_VIEW_PIN_SELFTEST");
  // Scripts must come from a chrome:// URL, so register the mod folder as a
  // chrome package (Sine and fx-autoconfig do the same).
  const manifest = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  manifest.initWithPath(%(manifest)s);
  Components.manager.QueryInterface(Ci.nsIComponentRegistrar).autoRegister(manifest);
  const fileUrl = name => "chrome://split-view-pin-test/content/" + name;
  const log = svpLog;
  log("loader started");

  Services.obs.addObserver(subject => {
    subject.addEventListener("load", () => {
      if (subject.location.href !== "chrome://browser/content/browser.xhtml") {
        return;
      }
      try {
        subject.windowUtils.loadSheetUsingURIString(
          fileUrl("chrome.css"), subject.windowUtils.AUTHOR_SHEET);
        Services.scriptloader.loadSubScriptWithOptions(fileUrl("split-view-pin.uc.js"), {
          target: subject,
          ignoreCache: true,
        });
        subject.setTimeout(() => {
          const pin = subject.gZenSplitViewPin;
          log(pin ? "mod running v" + pin.version : "mod NOT running");
          if (suite && !pin) {
            log("SELFTEST FAILED (mod not running)");
          }
          if (suite && pin) {
            const scope = { window: subject, document: subject.document };
            Services.scriptloader.loadSubScriptWithOptions(
              "chrome://split-view-pin-test/content/test/selftest.js",
              { target: scope, ignoreCache: true }
            );
            scope
              .splitViewPinSelfTest(subject, log, suite)
              .catch(e => log("SELFTEST FAILED: " + e))
              .then(() => Services.startup.quit(Ci.nsIAppStartup.eForceQuit));
          } else if (suite) {
            Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
          }
        }, 5000);
      } catch (e) {
        log("load error: " + e + "\\n" + e.stack);
      }
    }, { once: true });
  }, "chrome-document-global-created");
} catch (e) {
  svpLog("loader error: " + e + "\\n" + e.stack);
}
"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--zen", default=r"C:\Program Files\Zen Browser")
    zen = Path(parser.parse_args().zen)
    if not (zen / "zen.exe").exists():
        sys.exit(f"zen.exe not found in {zen}; pass --zen <install folder>")

    print(f"Copying {zen} -> {APP}")
    if APP.exists():
        shutil.rmtree(APP)
    shutil.copytree(zen, APP)

    (APP / "defaults" / "pref").mkdir(parents=True, exist_ok=True)
    (APP / "defaults" / "pref" / "config-prefs.js").write_text(CONFIG_PREFS, encoding="utf-8")
    log_file = PROFILE / "split-view-pin-test.log"
    manifest = BUILD / "chrome.manifest"
    manifest.write_text(
        f"content split-view-pin-test {MOD.as_uri()}/ contentaccessible=no\n",
        encoding="utf-8",
    )
    (APP / "config.js").write_text(
        CONFIG_JS % {
            "manifest": json.dumps(str(manifest)),
            "log": json.dumps(str(log_file)),
        },
        encoding="utf-8",
    )

    # Keep this copy from updating itself.
    policies_file = APP / "distribution" / "policies.json"
    policies = {"policies": {}}
    if policies_file.exists():
        policies = json.loads(policies_file.read_text(encoding="utf-8"))
    policies.setdefault("policies", {})["DisableAppUpdate"] = True
    policies_file.parent.mkdir(exist_ok=True)
    policies_file.write_text(json.dumps(policies, indent=2), encoding="utf-8")

    PROFILE.mkdir(parents=True, exist_ok=True)
    print("Done. Start it with zen-split-view-pin-mod\\test\\run-mod-test.cmd")


if __name__ == "__main__":
    main()

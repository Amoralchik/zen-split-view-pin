// Self-tests for the Split View Pin mod. They run inside the test browser only,
// started by run_selftest.py: each suite gets its own browser and profile.

async function splitViewPinSelfTest(window, log, suiteName) {
  const { gBrowser, gZenViewSplitter: s, gZenSplitViewPin: pin } = window;
  const { TabContextMenu, KeyboardEvent, MouseEvent, Services } = window;
  const doc = window.document;
  const byId = id => doc.getElementById(id);
  const sleep = ms => new Promise(r => window.setTimeout(r, ms));
  let failures = 0;

  const check = (ok, name) => {
    if (!ok) {
      failures++;
    }
    log(`${ok ? "PASS" : "FAIL"} ${name}`);
  };

  /** Waits until the condition holds, and still does a moment later. */
  const until = async (condition, name) => {
    const holds = () => {
      try {
        return !!condition();
      } catch (e) {
        return false;
      }
    };
    const end = Date.now() + 5000;
    let ok = false;
    while (!ok && Date.now() < end) {
      if (holds()) {
        await sleep(150);
        ok = holds();
      } else {
        await sleep(50);
      }
    }
    check(ok, name);
    if (!ok) {
      throw new Error(`stopped at: ${name}`);
    }
  };

  const open = async (...names) => {
    const tabs = names.map(name =>
      gBrowser.addTab(`data:text/html,<title>${name}</title><h1>${name}</h1>`, {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
        skipAnimation: true,
      })
    );
    await until(
      () => tabs.every(tab => tab.label === tab.linkedBrowser.contentTitle && !tab.hasAttribute("busy")),
      `opened ${names.join(", ")}`
    );
    return tabs;
  };
  const select = tab => {
    gBrowser.selectedTab = tab;
  };
  const containerOf = tab => tab.linkedBrowser.closest(".browserSidebarContainer");
  const shown = (...tabs) => {
    const view = s._data[s.currentView];
    return view?.tabs.length === tabs.length && tabs.every(tab => view.tabs.includes(tab));
  };
  const pinnedWith = (anchor, partner) =>
    pin.anchor === anchor && !!pin.pinnedGroup && shown(anchor, partner);
  const regularSplit = (...tabs) => !pin.anchor && !pin.pinnedGroup && shown(...tabs);
  const split = async (...tabs) => {
    select(tabs[0]);
    s.splitTabs(tabs, "vsep");
    await until(() => regularSplit(...tabs), "regular split");
  };

  const suites = {
    async switching() {
      const [a, b, c, d] = await open("A", "B", "C", "D");
      await split(a, b);
      select(b);
      pin.toggle(a);
      await until(() => pinnedWith(a, b), "pinning A keeps A+B on screen");

      select(c);
      await until(() => pinnedWith(a, c), "switching to C pairs it with A");
      check(!b.splitView, "B left the split");
      check(
        a.group?.hasAttribute("split-view-group") && a.group === c.group,
        "sidebar shows A+C as a split group"
      );
      check(!b.group, "B is back to a normal sidebar row");
      check(pin.pinnedGroup.layoutTree.children[0].tab === a, "A keeps its side (left)");

      select(d);
      await until(() => pinnedWith(a, d) && !c.splitView, "switching to D replaces C");

      pin.toggle(d);
      await until(() => pinnedWith(d, a), "moving the pin to D keeps the split");
      check(!a.hasAttribute("zen-split-anchored"), "A lost the pin badge");

      pin.unpin({ keepSplit: true });
      await until(() => regularSplit(a, d), "unpin + keep split leaves a regular split");
      check(
        s._data[s.currentView].layoutTree.children.map(x => x.tab).join() === [a, d].join() &&
          s._data[s.currentView].layoutTree.children[0].tab === a,
        "panels keep their order after unpinning"
      );

      pin.toggle(a);
      await until(() => pinnedWith(a, d), "pinned again");
      pin.unpin({ keepSplit: false });
      await until(
        () => !pin.anchor && !a.splitView && !d.splitView && !s.splitViewActive,
        "unpin + split out separates the tabs"
      );
    },

    async closing() {
      const [a, b, c] = await open("A", "B", "C");
      await split(a, b);
      pin.toggle(a);
      await until(() => pinnedWith(a, b), "A pinned");
      select(c);
      await until(() => pinnedWith(a, c), "A+C on screen");

      // Zen's panel actions on a pinned pair (1.26+).
      if (s.moveSplitPane) {
        s.moveSplitPane(containerOf(a), 1);
        select(b);
        await until(
          () => pinnedWith(a, b) && pin.pinnedGroup.layoutTree.children[1].tab === a,
          "a moved pinned panel stays on its new side"
        );
        s.toggleSplitOrientation(containerOf(a));
        select(c);
        await until(
          () => pinnedWith(a, c) && pin.pinnedGroup.layoutTree.direction === "column",
          "a changed orientation stays while switching tabs"
        );
      }

      gBrowser.removeTab(c, { animate: false });
      await until(() => pin.anchor === a && !c.isConnected, "closing the other tab keeps the pin");
      select(b);
      await until(() => pinnedWith(a, b), "the next tab joins the pin");
      gBrowser.removeTab(a, { animate: false });
      await until(
        () => !pin.anchor && !pin.pinnedGroup && !s.splitViewActive,
        "closing the pinned tab removes the pin"
      );
    },

    async panel() {
      const [b, c] = await open("B", "C");
      await split(b, c);
      const actions = byId("zen-split-view-actions");
      if (!actions) {
        check(
          !!doc.querySelector(".zen-view-splitter-header .zen-tab-pin-split-button"),
          "panel header has the pin button"
        );
        return;
      }
      const button = byId("zen-split-view-actions-pin");
      check(!!button, "actions popup has the pin button");
      const icon = () => window.getComputedStyle(button).listStyleImage;
      const size = el => {
        const { width, height } = el.getBoundingClientRect();
        return `${Math.round(width)}x${Math.round(height)}`;
      };
      const openActions = async tab => {
        pin.dotsOf(containerOf(tab)).dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        await until(
          () => actions.state === "open" && button.getBoundingClientRect().width > 0,
          "actions popup opens"
        );
      };

      await openActions(c);
      const neighbour = actions.querySelector(".zen-split-view-actions-expand");
      await until(() => size(button) === size(neighbour), "pin button is as big as its neighbours");
      check(icon().includes("/pin.svg"), "pin button shows the pin icon");
      button.doCommand();
      await until(() => pinnedWith(c, b), "actions button pins its panel");
      await until(() => actions.state === "closed", "actions popup closes");

      await openActions(b);
      check(icon().includes("/pin.svg"), "the other panel still offers to pin");
      actions.hidePopup();
      await until(() => actions.state === "closed", "actions popup closes");

      await openActions(c);
      check(icon().includes("/unpin.svg"), "pinned panel shows the unpin icon");
      button.doCommand();
      await until(
        () => byId("zen-split-unpin-menu")?.state === "open",
        "actions button opens the unpin menu"
      );
      byId("zen-split-unpin-menu").activateItem(byId("zen-split-unpin-keep-split"));
      await until(() => regularSplit(b, c), "unpin menu keeps the split");

      const menu = byId("zen-split-view-layout-menu");
      const item = id => byId(`zen-split-layout-${id}`);
      const openLayoutMenu = async tab => {
        await until(() => menu.state === "closed", "layout menu is closed");
        const layoutButton = containerOf(tab).querySelector(".zen-browser-toolbar-layout");
        // The menu finds its panel through the event that opened it.
        layoutButton.addEventListener(
          "splitpintest",
          e => menu.openPopup(layoutButton, { position: "after_start", triggerEvent: e }),
          { once: true }
        );
        layoutButton.dispatchEvent(new window.CustomEvent("splitpintest"));
        await until(() => menu.state === "open", "layout menu opens");
      };
      await openLayoutMenu(b);
      check(!item("pin").hidden && item("unpin-keep").hidden, "layout menu offers to pin");
      menu.activateItem(item("pin"));
      await until(() => pinnedWith(b, c), "layout menu pins its panel");
      await openLayoutMenu(b);
      check(
        item("pin").hidden && !item("unpin-keep").hidden && !item("unpin-out").hidden,
        "layout menu offers to unpin"
      );
      menu.activateItem(item("unpin-keep"));
      await until(() => regularSplit(b, c), "layout menu unpins");
    },

    async entry() {
      const [a, b, c] = await open("A", "B", "C");

      // Tab menu
      const menu = byId("tabContextMenu");
      const item = byId("context_zenPinSplitPanel");
      const openTabMenu = async tab => {
        await until(() => menu.state === "closed", "tab menu is closed");
        tab.addEventListener(
          "splitpintest",
          e => menu.openPopup(tab, { position: "after_start", triggerEvent: e }),
          { once: true }
        );
        tab.dispatchEvent(new window.CustomEvent("splitpintest"));
        await until(() => menu.state === "open" && TabContextMenu.contextTab === tab, "tab menu opens");
      };
      select(b);
      await openTabMenu(a);
      check(
        !item.hidden && item.getAttribute("label") === "Pin as Split View Panel",
        "tab menu offers to pin"
      );
      menu.activateItem(item);
      await until(
        () => pinnedWith(a, b) && gBrowser.selectedTab === b,
        "tab menu pins a tab beside the current one"
      );
      await openTabMenu(a);
      check(item.getAttribute("label") === "Unpin Split View Panel", "tab menu offers to unpin");
      menu.activateItem(item);
      await until(() => regularSplit(a, b), "tab menu unpins and keeps the split");
      s.unsplitCurrentView();
      await until(() => !s.splitViewActive, "split closed");

      // Shortcut
      const sameKey = [...doc.querySelectorAll("key")].filter(
        k =>
          k.getAttribute("key")?.toUpperCase() === "P" &&
          (k.getAttribute("modifiers") ?? "").split(/[ ,]+/).sort().join() === "accel,alt"
      );
      check(sameKey.length === 1, "no other shortcut uses Ctrl+Alt+P");
      const tip = Components.classes["@mozilla.org/text-input-processor;1"].createInstance(
        Components.interfaces.nsITextInputProcessor
      );
      const press = () => {
        if (!tip.beginInputTransactionForTests(window)) {
          throw new Error("can't send keys");
        }
        const keys = [
          ["Control", "ControlLeft", 17],
          ["Alt", "AltLeft", 18],
          ["p", "KeyP", 80],
        ].map(([key, code, keyCode]) => new KeyboardEvent("", { key, code, keyCode }));
        keys.forEach(key => tip.keydown(key));
        keys.reverse().forEach(key => tip.keyup(key));
      };
      select(a);
      await until(() => gBrowser.selectedTab === a, "A selected");
      press();
      await until(() => pin.anchor === a, "shortcut pins the current tab");
      select(c);
      await until(() => pinnedWith(a, c), "the next tab joins it");
      press();
      await until(() => regularSplit(a, c), "shortcut unpins and keeps the split");
    },

    /** A Zen without the methods the mod needs. */
    async failure() {
      const fake = { _data: [], updateSplitView() {} };
      const original = fake.updateSplitView;
      const notice = () =>
        window.gNotificationBox.getNotificationWithValue("zen-split-view-pin-failed");
      window.gZenSplitViewPin = undefined;
      window.gZenViewSplitter = fake;
      Services.scriptloader.loadSubScriptWithOptions(
        "chrome://split-view-pin-test/content/split-view-pin.uc.js",
        { target: window, ignoreCache: true }
      );
      await until(() => notice(), "failed start shows a notification");
      check(
        !window.gZenSplitViewPin && fake.updateSplitView === original,
        "failed start changes nothing"
      );
    },
  };

  try {
    await window.gZenWorkspaces?.promiseInitialized;
    await suites[suiteName]();
  } catch (error) {
    failures++;
    log(`FAIL ${error}\n${error.stack}`);
  }
  log(failures ? `SELFTEST FAILED (${failures})` : "SELFTEST PASSED");
}

// Self-test for the Split View Pin mod. Runs inside the test browser only (the
// test loader runs it when the window starts with the "selftest" flag file).
// Results are written to the test log; the tabs it opens are closed at the end.

async function splitViewPinSelfTest(window, log) {
  const { gBrowser, gZenViewSplitter: s, gZenSplitViewPin: pin } = window;
  const wait = (ms = 400) => new Promise(r => window.setTimeout(r, ms));
  let failures = 0;
  const check = (ok, name) => {
    if (!ok) {
      failures++;
    }
    log(`${ok ? "PASS" : "FAIL"} ${name}`);
  };
  const principal = window.Services.scriptSecurityManager.getSystemPrincipal();
  const open = n =>
    gBrowser.addTab(`data:text/html,<title>pin-test-${n}</title><h1>${n}</h1>`, {
      triggeringPrincipal: principal,
      skipAnimation: true,
    });

  const [a, b, c, d] = [1, 2, 3, 4].map(open);
  await wait(1500);
  try {
    gBrowser.selectedTab = b;
    s.splitTabs([a, b], "vsep");
    await wait();
    check(s.splitViewActive && a.splitView && b.splitView, "regular split of A+B");

    pin.toggle(a);
    await wait();
    check(pin.anchor === a, "A is pinned");
    check(pin.pinnedGroup?.tabs.includes(b), "pinned pair is A+B");

    gBrowser.selectedTab = c;
    await wait();
    const group = pin.pinnedGroup;
    check(group?.tabs.includes(a) && group.tabs.includes(c), "switching to C pairs it with A");
    check(!b.splitView, "B left the split");
    check(s.splitViewActive, "split view stays active");
    check(
      a.group?.hasAttribute("split-view-group") && a.group === c.group,
      "sidebar shows A+C as a split group"
    );
    check(!b.group, "B is back to a normal sidebar row");
    check(
      group.layoutTree.children[0].tab === a,
      "A keeps its side (left)"
    );

    gBrowser.selectedTab = d;
    await wait();
    check(pin.pinnedGroup?.tabs.includes(d) && !c.splitView, "switching to D replaces C");

    pin.toggle(d); // pin the other panel of the pair
    await wait();
    check(pin.anchor === d && !a.hasAttribute("zen-split-anchored"), "pin moved to D");
    check(pin.pinnedGroup?.tabs.includes(a) && s.splitViewActive, "moving the pin keeps the split");

    pin.unpin({ keepSplit: true });
    await wait();
    const kept = s._data[s.currentView];
    check(!pin.anchor && kept && !kept.anchored, "unpin + keep split leaves a regular split");
    check(
      kept?.layoutTree.children.map(x => x.tab).join() === [a, d].join(),
      "panels keep their order after unpinning"
    );

    pin.toggle(a);
    await wait();
    pin.unpin({ keepSplit: false });
    await wait();
    check(!pin.anchor && !a.splitView && !d.splitView, "unpin + split out separates the tabs");

    const header = document =>
      document.querySelector(".zen-view-splitter-header .zen-tab-pin-split-button");
    s.splitTabs([b, c], "vsep");
    await wait();
    check(!!header(window.document), "panel header has the pin button");
    s.unsplitCurrentView();
    await wait();
  } catch (error) {
    failures++;
    log(`FAIL exception: ${error}\n${error.stack}`);
  } finally {
    for (const tab of [a, b, c, d]) {
      if (tab.isConnected) {
        gBrowser.removeTab(tab, { animate: false });
      }
    }
  }
  log(failures ? `SELFTEST FAILED (${failures})` : "SELFTEST PASSED");
}

// ==UserScript==
// @name           Split View Pin
// @description    Pin a split view panel in Zen so it stays visible while you switch tabs.
// @include        main
// @version        0.1.0
// ==/UserScript==

// Works as a Sine JS mod and as an fx-autoconfig script. It runs in the browser
// window and wraps public methods of Zen's split view (gZenViewSplitter) at
// runtime, so no browser files are changed.

(function () {
  "use strict";

  const VERSION = "0.1.0";
  const LOG = "[Split View Pin]";

  if (window.gZenSplitViewPin) {
    return;
  }

  const PATCHED_METHODS = [
    "updateSplitView",
    "removeTabFromGroup",
    "removeGroup",
    "splitTabs",
    "_createHeader",
    "toggleShortcut",
    "storeDataForSessionStore",
    "contextSplitTabs",
    "onLocationChange",
    "createEmptySplit",
    "updateContextMenuItems",
  ];

  class SplitViewPin {
    version = VERSION;

    /** @type {Tab|null} The pinned tab. */
    anchor = null;

    /** Side, size and direction of the pinned panel, to rebuild the pair the same way. */
    anchorLayout = null;

    /** Set while removeTabFromGroup() removes the partner of the pinned pair. */
    keepAnchorOnce = false;

    orig = {};

    constructor(splitter) {
      this.s = splitter;
      for (const name of PATCHED_METHODS) {
        if (typeof splitter[name] !== "function") {
          throw new Error(`gZenViewSplitter.${name} is missing`);
        }
        this.orig[name] = splitter[name].bind(splitter);
        splitter[name] = (...args) => this[name](...args);
      }

      window.addEventListener("TabClose", event => {
        if (event.target === this.anchor) {
          this.clearAnchor();
        }
      });

      // Headers created before this script ran don't have the pin button yet.
      for (const header of document.querySelectorAll(
        ".zen-view-splitter-header-container"
      )) {
        this.addPinButton(header, header.closest(".browserSidebarContainer"));
      }
    }

    // ----- helpers ---------------------------------------------------------

    get canSplit() {
      if ("canSplit" in this.s) {
        return this.s.canSplit;
      }
      return !window.gZenVerticalTabsManager?.hidesTabsToolbar;
    }

    get pinnedGroup() {
      return this.s._data.find(group => group.anchored) ?? null;
    }

    isInPair(tab) {
      return !!this.pinnedGroup?.tabs.includes(tab);
    }

    dispatchItemEvent(eventName, item) {
      item.dispatchEvent(
        new CustomEvent(eventName, {
          detail: { item },
          bubbles: true,
          cancelable: false,
        })
      );
    }

    /**
     * Runs callback with split view transitions off, and flushes styles before
     * turning them back on, so panels land in place without animating.
     */
    withoutTransition(callback) {
      const panel = this.s.tabBrowserPanel;
      panel.classList.add("zen-split-view-no-transition");
      try {
        const result = callback();
        panel.getBoundingClientRect();
        return result;
      } finally {
        requestAnimationFrame(() =>
          panel.classList.remove("zen-split-view-no-transition")
        );
      }
    }

    setAnchor(tab) {
      this.anchor = tab;
      tab.setAttribute("zen-split-anchored", "true");
      tab.linkedBrowser
        ?.closest(".browserSidebarContainer")
        ?.setAttribute("zen-split-anchored", "true");
    }

    clearAnchor() {
      const tab = this.anchor;
      this.anchor = null;
      if (!tab) {
        return;
      }
      tab.removeAttribute("zen-split-anchored");
      tab.linkedBrowser
        ?.closest(".browserSidebarContainer")
        ?.removeAttribute("zen-split-anchored");
    }

    rememberLayout(group, anchor = this.anchor) {
      const root = group.layoutTree;
      const leaf = anchor && this.s.getSplitNodeFromTab(anchor);
      if (
        !leaf ||
        leaf.parent !== root ||
        root.children.length !== 2 ||
        root.children.some(child => !child.tab)
      ) {
        this.anchorLayout = null;
        return;
      }
      this.anchorLayout = {
        direction: root.direction,
        anchorIndex: root.children.indexOf(leaf),
        anchorSize: leaf.sizeInParent,
      };
    }

    setDirection(group, gridType) {
      const direction = gridType === "hsep" ? "column" : "row";
      this.withoutTransition(() => {
        if (group.layoutTree.direction !== direction) {
          group.layoutTree.direction = direction;
          group.gridType = direction === "row" ? "vsep" : "hsep";
          this.rememberLayout(group);
        }
        if (this.s.currentView === this.s._data.indexOf(group)) {
          this.s.activateSplitView(group, true);
        }
      });
    }

    // ----- pairing ---------------------------------------------------------

    canPair(tab) {
      const anchor = this.anchor;
      if (!anchor || !tab || tab === anchor || !this.canSplit) {
        return false;
      }
      if (this.s.waitingForSplitTab) {
        // A new split is being created for this tab (createEmptySplit).
        return false;
      }
      if (!anchor.isConnected || anchor.closing || tab.closing) {
        return false;
      }
      if (
        tab.hasAttribute("zen-empty-tab") ||
        tab.hasAttribute("zen-glance-tab")
      ) {
        return false;
      }
      // Essentials are shared between spaces, other tabs must share the space.
      const tabSpace = tab.getAttribute("zen-workspace-id");
      const anchorSpace = anchor.getAttribute("zen-workspace-id");
      return (
        tab.hasAttribute("zen-essential") ||
        anchor.hasAttribute("zen-essential") ||
        !tabSpace ||
        !anchorSpace ||
        tabSpace === anchorSpace
      );
    }

    pairWithAnchor(tab) {
      this.withoutTransition(() => this.doPair(tab));
    }

    doPair(tab) {
      const s = this.s;
      const anchor = this.anchor;
      let group = this.pinnedGroup;
      if (group) {
        const previous = group.tabs.find(t => t !== anchor);
        if (previous && previous !== tab) {
          // Swap the partner while the split stays active, so the pinned
          // panel never jumps to full size and back.
          this.ungroupPair(group);
          s.resetTabState(previous, false);
          const leaf = s.getSplitNodeFromTab(previous);
          leaf.tab = tab;
          s._tabToSplitNode.delete(previous);
          group.tabs[group.tabs.indexOf(previous)] = tab;
          this.groupPair(group, tab);
        }
        s.activateSplitView(group, true);
        return;
      }

      const {
        direction = "row",
        anchorIndex = 0,
        anchorSize = 50,
      } = this.anchorLayout ?? {};
      const anchorFirst = anchorIndex === 0;
      const tabs = anchorFirst ? [anchor, tab] : [tab, anchor];
      const gridType = direction === "row" ? "vsep" : "hsep";
      const layoutTree = s.calculateLayoutTree(tabs, gridType);
      for (const child of layoutTree.children) {
        child.sizeInParent = child.tab === anchor ? anchorSize : 100 - anchorSize;
      }
      group = { anchored: true, groupId: null, gridType, tabs, layoutTree };
      s._data.push(group);
      this.groupPair(group, tab);
      s.activateSplitView(group);
    }

    /**
     * Shows the pinned pair as a split view group in the sidebar. The pinned
     * tab moves next to its partner, so the rest of the list doesn't shift.
     */
    groupPair(group, partner) {
      const anchor = this.anchor;
      const cantGroup = tab =>
        tab.hasAttribute("zen-essential") ||
        tab.hasAttribute("zen-live-folder-item-id") ||
        tab.group?.hasAttribute("split-view-group");
      if (
        !anchor ||
        cantGroup(anchor) ||
        cantGroup(partner) ||
        anchor.pinned !== partner.pinned
      ) {
        return; // The pair still works, it just isn't grouped in the sidebar.
      }
      const tabGroup = gBrowser.addTabGroup([...group.tabs], {
        label: "",
        showCreateUI: false,
        insertBefore: partner,
        forSplitView: true,
      });
      if (!tabGroup) {
        return;
      }
      tabGroup.setAttribute("split-view-group", "true");
      group.groupId = tabGroup.id;
      this.dispatchItemEvent("ZenSplitViewTabsSplit", tabGroup);
    }

    ungroupPair(group) {
      if (!group.groupId) {
        return;
      }
      // ungroupTab() puts the tab right after the group, so go backwards.
      for (const tab of [...group.tabs].reverse()) {
        if (tab.group?.id === group.groupId) {
          gBrowser.ungroupTab(tab);
          this.dispatchItemEvent("ZenTabRemovedFromSplit", tab);
        }
      }
      group.groupId = null;
    }

    detachFromPair(tab) {
      const index = this.s._data.findIndex(
        group => group.anchored && group.tabs.includes(tab)
      );
      if (index < 0) {
        return;
      }
      this.s.removeGroup(index, { keepAnchor: tab !== this.anchor });
      if (gBrowser.selectedTab === tab) {
        tab.linkedBrowser.docShellIsActive = true;
      }
    }

    // ----- pin / unpin -----------------------------------------------------

    toggle(tab) {
      tab = gZenGlanceManager.getTabOrGlanceParent(tab);
      if (tab === this.anchor) {
        this.unpin();
        return;
      }
      this.withoutTransition(() => this.pin(tab));
    }

    pin(tab) {
      const s = this.s;
      if (this.anchor) {
        const pinned = this.pinnedGroup;
        if (pinned?.tabs.includes(tab)) {
          // The other panel of the pinned pair: just move the pin.
          this.clearAnchor();
          this.setAnchor(tab);
          this.rememberLayout(pinned);
          return;
        }
        // A panel of another split: the old pair stays a regular split.
        this.unpin({ keepSplit: true });
      }

      let partner = gBrowser.selectedTab;
      const groupIndex = s._data.findIndex(group => group.tabs.includes(tab));
      if (groupIndex >= 0) {
        const group = s._data[groupIndex];
        if (partner === tab || !group.tabs.includes(partner)) {
          partner = group.tabs.find(t => t !== tab);
        }
        this.rememberLayout(group, tab);
        s.removeTabFromGroup(tab, groupIndex, {
          forUnsplit: true,
          changeTab: false,
        });
      } else {
        this.anchorLayout = null;
      }

      this.setAnchor(tab);
      if (partner && partner !== tab) {
        if (gBrowser.selectedTab === partner) {
          s.onLocationChange(partner.linkedBrowser);
        } else {
          gBrowser.selectedTab = partner;
        }
      }
    }

    /**
     * @param {object} [options]
     * @param {boolean} [options.keepSplit=true] Keep the two panels as a
     *   regular split view, or split both tabs out.
     */
    unpin({ keepSplit = true } = {}) {
      const s = this.s;
      const index = s._data.findIndex(group => group.anchored);
      if (index < 0) {
        this.clearAnchor();
        return;
      }
      this.withoutTransition(() => {
        const group = s._data[index];
        if (!keepSplit) {
          s.removeGroup(index);
          return;
        }
        if (group.groupId) {
          // Already a split group in the sidebar: it becomes a regular split.
          this.rememberLayout(group);
          delete group.anchored;
          this.clearAnchor();
          return;
        }
        // Copy first: removeGroup() reverses the group's tabs in place.
        const tabs = [...group.tabs];
        const sizes = group.layoutTree.children.map(c => c.sizeInParent);
        const { gridType } = group;
        const selectedIndex = tabs.indexOf(gBrowser.selectedTab);
        s.removeGroup(index);
        const split = s.splitTabs(tabs, gridType, selectedIndex, {
          activate: selectedIndex >= 0,
        });
        if (split?.layoutTree.children.length === sizes.length) {
          split.layoutTree.children.forEach(
            (child, i) => (child.sizeInParent = sizes[i])
          );
          if (s.currentView === s._data.indexOf(split)) {
            s.applyGridLayout(split.layoutTree);
          }
        }
      });
    }

    openUnpinMenu(button) {
      let popup = document.getElementById("zen-split-unpin-menu");
      if (!popup) {
        popup = document.createXULElement("menupopup");
        popup.id = "zen-split-unpin-menu";
        const items = [
          ["zen-split-unpin-keep-split", "Unpin and Keep Split"],
          ["zen-split-unpin-split-out", "Unpin and Split Out"],
        ];
        for (const [id, label] of items) {
          const item = document.createXULElement("menuitem");
          item.id = id;
          item.setAttribute("label", label);
          popup.appendChild(item);
        }
        popup.addEventListener("command", event => {
          this.unpin({
            keepSplit: event.target.id === "zen-split-unpin-keep-split",
          });
        });
        document.getElementById("mainPopupSet").appendChild(popup);
      }
      popup.openPopup(button, "after_start");
    }

    addPinButton(root, container) {
      const header = root?.querySelector(".zen-view-splitter-header");
      if (!header || !container || header.querySelector(".zen-tab-pin-split-button")) {
        return;
      }
      const button = document.createXULElement("toolbarbutton");
      button.classList.add("zen-tab-pin-split-button");
      button.setAttribute(
        "tooltiptext",
        "Pin this panel: it stays visible while you switch tabs"
      );
      button.addEventListener("click", event => {
        event.stopPropagation();
        const tab = gBrowser.getTabForBrowser(container.querySelector("browser"));
        if (!tab) {
          return;
        }
        if (tab === this.anchor) {
          this.openUnpinMenu(button);
        } else {
          this.toggle(tab);
        }
      });
      const unsplit = header.querySelector(".zen-tab-unsplit-button");
      header.insertBefore(button, unsplit);
    }

    // ----- wrapped gZenViewSplitter methods --------------------------------

    updateSplitView(tab) {
      const inSplit = this.s._data.some(group => group.tabs.includes(tab));
      if (!inSplit && this.canPair(tab)) {
        this.pairWithAnchor(tab);
        return undefined;
      }
      return this.orig.updateSplitView(tab);
    }

    removeTabFromGroup(tab, groupIndex, options = {}) {
      if (typeof groupIndex === "undefined") {
        groupIndex = this.s._data.findIndex(group => group.tabs.includes(tab));
      }
      const group = this.s._data[groupIndex];
      if (group?.anchored && tab !== this.anchor) {
        options = { ...options };
        if (tab.closing && options.changeTab === undefined) {
          // Let tabbrowser pick the next tab, it gets paired with the pin.
          options.changeTab = false;
        }
        this.keepAnchorOnce = true;
      }
      try {
        return this.orig.removeTabFromGroup(tab, groupIndex, options);
      } finally {
        this.keepAnchorOnce = false;
      }
    }

    removeGroup(groupIndex, { keepAnchor } = {}) {
      const group = this.s._data[groupIndex];
      if (group?.anchored) {
        this.rememberLayout(group);
        if (!(keepAnchor ?? this.keepAnchorOnce)) {
          this.clearAnchor();
        }
      }
      return this.orig.removeGroup(groupIndex);
    }

    splitTabs(tabs, gridType, initialIndex = 0, options = {}) {
      const s = this.s;
      const wanted = (tabs ?? [])
        .filter(t => !t.hidden && !t.hasAttribute("zen-empty-tab"))
        .map(t => gZenGlanceManager.getTabOrGlanceParent(t))
        .filter((t, i, arr) => arr.indexOf(t) === i);
      const index = s._data.findIndex(
        group => group.anchored && group.tabs.some(t => wanted.includes(t))
      );
      if (index >= 0 && wanted.length >= 2) {
        const group = s._data[index];
        if (wanted.every(t => group.tabs.includes(t))) {
          // Same tabs, only the layout changes.
          this.setDirection(group, gridType);
          return group;
        }
        // New tabs are joining: the pinned pair becomes a regular split.
        const merged = [...new Set([...group.tabs, ...wanted])];
        if (merged.length > s.MAX_TABS) {
          gZenUIManager.showToast("zen-split-view-limit-toast");
          return undefined;
        }
        s.removeGroup(index);
        return this.orig.splitTabs(merged, gridType, initialIndex, options);
      }
      return this.orig.splitTabs(tabs, gridType, initialIndex, options);
    }

    _createHeader(container) {
      const header = this.orig._createHeader(container);
      this.addPinButton(header, container);
      return header;
    }

    toggleShortcut(gridType) {
      const current = this.s._data[this.s.currentView];
      if (gridType !== "unsplit" && current?.anchored) {
        this.setDirection(current, gridType);
        return undefined;
      }
      return this.orig.toggleShortcut(gridType);
    }

    storeDataForSessionStore() {
      const data = this.orig.storeDataForSessionStore();
      // A pinned pair without a sidebar group can't be restored, skip it.
      // A grouped one comes back as a regular split view.
      return data.filter(
        (_, i) => !(this.s._data[i]?.anchored && !this.s._data[i].groupId)
      );
    }

    contextSplitTabs(otherTabHint = null) {
      const current = gZenGlanceManager.getTabOrGlanceParent(
        TabContextMenu.contextTab || gBrowser.selectedTab
      );
      if (
        !otherTabHint &&
        !current.multiselected &&
        (current.selected || current.splitView) &&
        this.isInPair(current)
      ) {
        // "Add Split View..." on a tab of the pinned pair.
        gBrowser.selectedTab = current;
        this.s.createEmptySplit();
        return undefined;
      }
      return this.orig.contextSplitTabs(otherTabHint);
    }

    onLocationChange(browser) {
      const result = this.orig.onLocationChange(browser);
      const tab = gBrowser.selectedTab;
      if (this.isInPair(tab) && !tab.hasAttribute("zen-empty-tab")) {
        document.getElementById("cmd_zenNewEmptySplit")?.removeAttribute("disabled");
      }
      return result;
    }

    createEmptySplit(side) {
      this.detachFromPair(gBrowser.selectedTab);
      return this.orig.createEmptySplit(side);
    }

    updateContextMenuItems() {
      const result = this.orig.updateContextMenuItems();
      const contextTab = TabContextMenu.contextTab;
      const tabs = contextTab?.multiselected ? gBrowser.selectedTabs : [contextTab];
      if (tabs.length && tabs.every(tab => tab && this.isInPair(tab))) {
        const item = document.getElementById("context_zenSplitTabs");
        document.l10n.setAttributes(item, "tab-zen-split-tabs", { tabCount: 1 });
        item.removeAttribute("hidden");
        const share = document.getElementById("context_zenShareSplitView");
        if (share) {
          share.hidden = true;
        }
      }
      return result;
    }
  }

  let attempts = 0;
  function start() {
    const splitter = window.gZenViewSplitter;
    if (!splitter?._data || !window.gBrowser?.tabpanels) {
      if (++attempts < 50) {
        setTimeout(start, 200);
      } else {
        console.error(LOG, "gZenViewSplitter not found, is this Zen Browser?");
      }
      return;
    }
    try {
      window.gZenSplitViewPin = new SplitViewPin(splitter);
      console.info(LOG, `v${VERSION} loaded`);
    } catch (error) {
      console.error(LOG, "failed to start:", error);
    }
  }

  if (document.readyState === "complete") {
    start();
  } else {
    window.addEventListener("load", start, { once: true });
  }
})();

/*
 * External Auditor Framework — UI route map.
 *
 * Classic browser script (no modules, no build step) that attaches
 * window.EAF_UI_ROUTES. The sidebar groups and hub bar render from this map,
 * while existing legacy tab IDs stay routable so old call sites keep working.
 */
(function (root) {
  "use strict";

  var TAB_LABELS = {
    home: "Home",
    workpapers: "Workpapers",
    overview: "Overview",
    agent: "Agent Live",
    history: "AI Work History",
    wizard: "Audit setup",
    planning: "Planning & risk",
    allocation: "Team & allocation",
    sections: "Sections",
    leadsheets: "Lead sheets",
    groups: "Group planning",
    monthly: "Monthly analysis",
    data: "TB-to-GL & Samples",
    exceptions: "Findings",
    completion: "Completion & reporting",
    review: "Senior review",
    setup: "Engagement profile",
    standards: "Standards library",
  };

  var GROUPS = [
    {
      id: "home",
      label: "Home",
      defaultTab: "home",
      icon: "home",
      hub: [],
    },
    {
      id: "workpapers",
      label: "Workpapers",
      defaultTab: "workpapers",
      icon: "workpapers",
      // The master-detail workpapers view is the hub. Legacy workpapers tabs
      // stay routable through switchTab and the fixed "Workpapers" hub button
      // acts as the way back from those direct routes.
      hub: [
        { id: "workpapers", label: "Workpapers" },
      ],
    },
    {
      id: "review",
      label: "Review",
      defaultTab: "exceptions",
      icon: "review",
      hub: [
        { id: "exceptions", label: "Findings" },
        { id: "completion", label: "Completion" },
        { id: "review", label: "Sign-off" },
      ],
    },
    {
      id: "data",
      label: "Data",
      defaultTab: "data",
      icon: "data",
      hub: [
        { id: "data", label: "Client records" },
        { id: "monthly", label: "Month by month" },
      ],
    },
    {
      id: "settings",
      label: "Settings",
      defaultTab: "setup",
      icon: "settings",
      hub: [
        { id: "setup", label: "Client and firm" },
        { id: "standards", label: "Standards library" },
      ],
    },
  ];

  // Every legacy tab ID (including tabs reached directly rather than from the
  // hub bar) maps to its sidebar group. Unknown tabs fall back to home.
  var TAB_GROUP = {
    home: "home",
    workpapers: "workpapers",
    overview: "home",
    agent: "home",
    history: "home",
    wizard: "workpapers",
    planning: "workpapers",
    allocation: "workpapers",
    sections: "workpapers",
    leadsheets: "workpapers",
    groups: "workpapers",
    exceptions: "review",
    completion: "review",
    review: "review",
    data: "data",
    monthly: "data",
    setup: "settings",
    standards: "settings",
  };

  function groupForTab(tab) {
    var key = String(tab == null ? "" : tab).trim();
    return Object.prototype.hasOwnProperty.call(TAB_GROUP, key) ? TAB_GROUP[key] : "home";
  }

  function defaultTabForGroup(groupId) {
    for (var i = 0; i < GROUPS.length; i += 1) {
      if (GROUPS[i].id === groupId) return GROUPS[i].defaultTab;
    }
    return GROUPS[0].defaultTab;
  }

  function hubTabsForGroup(groupId) {
    for (var i = 0; i < GROUPS.length; i += 1) {
      if (GROUPS[i].id === groupId) {
        return GROUPS[i].hub.map(function (item) {
          return { id: item.id, label: item.label };
        });
      }
    }
    return [];
  }

  root.EAF_UI_ROUTES = {
    GROUPS: GROUPS,
    TAB_LABELS: TAB_LABELS,
    groupForTab: groupForTab,
    defaultTabForGroup: defaultTabForGroup,
    hubTabsForGroup: hubTabsForGroup,
  };
})(typeof window !== "undefined" ? window : this);

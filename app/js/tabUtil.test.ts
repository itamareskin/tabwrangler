import {
  AVERAGE_TAB_BYTES_SIZE,
  findPositionByHostnameAndTitle,
  findPositionByURL,
  findTabsToCloseCandidates,
  getTabIdsOlderThan,
  getTabLockStatus,
  getURLPositionFilterByWrangleOption,
  getUrlTimeoutRuleMatch,
  getWhitelistMatch,
  makeTabPersistKey,
  shouldFreezeActiveTabTimer,
  wrangleTabsAndPersist,
} from "./tabUtil";
import { TextEncoder } from "util";
import { setSavedTabs } from "./actions/localStorageActions";
import settings from "./settings";

function createTab(overrides: Partial<chrome.tabs.Tab>): chrome.tabs.Tab {
  return {
    active: false,
    autoDiscardable: false,
    discarded: false,
    frozen: false,
    groupId: 1,
    highlighted: false,
    id: 1,
    index: 1,
    incognito: false,
    pinned: false,
    selected: false,
    title: "",
    url: "https://github.com/tabwrangler/tabwrangler",
    windowId: 1,
    ...overrides,
  };
}

beforeEach(async () => {
  await chrome.storage.local.clear();
});

describe("wrangleTabsAndPersist", () => {
  test("wrangles new tabs", async () => {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore:next-line
    settings.get = jest.fn(() => 5); //maxTabs

    const testTabs = [createTab({ id: 2 }), createTab({ id: 3 }), createTab({ id: 4 })];
    await wrangleTabsAndPersist(testTabs);

    expect(window.chrome.tabs.remove).toHaveBeenCalledTimes(1);
    expect(window.chrome.tabs.remove).toHaveBeenCalledWith([2, 3, 4]);

    const data = await chrome.storage.local.get("persist:localStorage");
    expect(data["persist:localStorage"].savedTabs.map((tab: chrome.tabs.Tab) => tab.id)).toEqual([
      4, 3, 2,
    ]);
  });

  test("wrangles max tabs", async () => {
    const testTabs = [
      createTab({ id: 2 }),
      createTab({ id: 3 }),
      createTab({ id: 4 }),
      createTab({ id: 5 }),
    ];

    await wrangleTabsAndPersist(testTabs);

    expect(window.chrome.tabs.remove).toHaveBeenCalledTimes(1);
    expect(window.chrome.tabs.remove).toHaveBeenCalledWith([2, 3, 4, 5]);

    const data = await chrome.storage.local.get("persist:localStorage");
    expect(data["persist:localStorage"].totalTabsWrangled).toEqual(4);
  });

  test("replaces duplicate tab in the corral if exact URL matches", async () => {
    settings.get = jest
      .fn()
      .mockImplementationOnce(() => 100)
      .mockImplementationOnce(() => "exactURLMatch");
    await setSavedTabs([
      createTab({ id: 1, url: "https://www.github.com" }),
      createTab({ id: 2, url: "https://www.google.com" }),
      createTab({ id: 3, url: "https://www.nytimes.com" }),
    ]);

    const testTabs = [createTab({ id: 4, url: "https://www.nytimes.com" })];

    await wrangleTabsAndPersist(testTabs);
    expect(window.chrome.tabs.remove).toHaveBeenCalledWith([4]);
    const data = await chrome.storage.local.get("persist:localStorage");
    expect(data["persist:localStorage"].totalTabsWrangled).toEqual(1);
  });

  test("replaces duplicate tab in the corral if hostname and title match", async () => {
    settings.get = jest
      .fn()
      .mockImplementationOnce(() => 100)
      .mockImplementationOnce(() => "hostnameAndTitleMatch");
    await setSavedTabs([
      createTab({ id: 1, url: "https://www.github.com", title: "Github" }),
      createTab({ id: 2, url: "https://www.google.com", title: "Google" }),
      createTab({ id: 3, url: "https://www.nytimes.com", title: "New York Times" }),
    ]);

    const testTabs = [
      createTab({ id: 4, url: "https://www.nytimes.com", title: "New York Times" }),
    ];

    await wrangleTabsAndPersist(testTabs);

    expect(window.chrome.tabs.remove).toHaveBeenCalledTimes(1);
    expect(window.chrome.tabs.remove).toHaveBeenCalledWith([4]);
    const data = await chrome.storage.local.get("persist:localStorage");
    expect(data["persist:localStorage"].totalTabsWrangled).toEqual(1);
  });

  test("Tab saved size should not be higher than average", async () => {
    // respectively: 237, 1050 and 240 bytes as stored, when this test has been added
    const testTabs = [
      createTab({ id: 1, url: "https://www.github.com" }),
      createTab({
        id: 2,
        url: "https://httpbin.org/get?a=longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls",
      }),
      createTab({ id: 3, url: "https://www.wikipedia.org" }),
    ];

    await wrangleTabsAndPersist(testTabs);

    const encodedSize = (value: Array<chrome.tabs.Tab>) =>
      new TextEncoder().encode(JSON.stringify(value)).length;

    const data = await chrome.storage.local.get("persist:localStorage");

    const wrangledTabs = data["persist:localStorage"].totalTabsWrangled;
    const savedTabsSize = encodedSize(
      data["persist:localStorage"].savedTabs.splice(0, wrangledTabs),
    );
    expect(savedTabsSize).toBeGreaterThan(0);
    expect(savedTabsSize / testTabs.length).toBeLessThanOrEqual(AVERAGE_TAB_BYTES_SIZE);
  });

  test.failing(
    "Tab saved size should not be higher than average (using getBytesInUse)",
    async () => {
      // respectively: 237, 1050 and 240 bytes as stored, when this test has been added
      const testTabs = [
        createTab({ id: 1, url: "https://www.github.com" }),
        createTab({
          id: 2,
          url: "https://httpbin.org/get?a=longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls_longargumenttochecksizeofurls",
        }),
        createTab({ id: 3, url: "https://www.wikipedia.org" }),
      ];

      await wrangleTabsAndPersist(testTabs);

      // StorageLocalPersistState has some extra overhead compared to the bare `savedTabs`
      // but AVERAGE_TAB_BYTES_SIZE should be generous enough to cover that
      const size = await chrome.storage.local.getBytesInUse();

      expect(size).toBeGreaterThan(0); // fails here because getBytesInUse() returns 0 in nodejs
      expect(size / testTabs.length).toBeLessThanOrEqual(AVERAGE_TAB_BYTES_SIZE);
    },
  );
});

describe("filter", () => {
  const savedTabs = [
    createTab({ id: 1, url: "https://www.github.com", title: "GitHub" }),
    createTab({ id: 2, url: "https://www.google.com", title: "Google" }),
    createTab({
      id: 3,
      url: "https://www.nytimes.com",
      title: "The New York Times - Breaking News, World News & Multimedia",
    }),
  ];

  test("should return index of tab if the url matches", () => {
    expect(findPositionByURL(savedTabs, "https://www.nytimes.com")).toBe(2);
  });

  test("should return -1 if the url does not match any tab", () => {
    expect(findPositionByURL(savedTabs, "https://www.mozilla.org")).toBe(-1);
  });

  test("should return -1 if the url is undefined", () => {
    expect(findPositionByURL(savedTabs)).toBe(-1);
  });

  test("should return -1 if the url is null", () => {
    expect(findPositionByURL(savedTabs, null)).toBe(-1);
  });

  test("should return index of tab if the url matches", () => {
    expect(
      findPositionByHostnameAndTitle(
        savedTabs,
        "https://www.nytimes.com",
        "The New York Times - Breaking News, World News & Multimedia",
      ),
    ).toBe(2);
  });

  test("should return -1 of tab if no title provided", () => {
    expect(findPositionByHostnameAndTitle(savedTabs, "https://www.nytimes.com")).toBe(-1);
  });
});

describe("getWhitelistMatch", () => {
  test("returns the matching pattern when the URL contains it", () => {
    expect(getWhitelistMatch("https://www.github.com/foo", { whitelist: ["github.com"] })).toBe(
      "github.com",
    );
  });

  test("returns the first matching pattern when multiple match", () => {
    expect(
      getWhitelistMatch("https://www.github.com/foo", { whitelist: ["github.com", "github"] }),
    ).toBe("github.com");
  });

  test("returns null when no pattern matches", () => {
    expect(getWhitelistMatch("https://www.github.com", { whitelist: ["google.com"] })).toBeNull();
  });

  test("returns null when the whitelist is empty", () => {
    expect(getWhitelistMatch("https://www.github.com", { whitelist: [] })).toBeNull();
  });

  test("returns null when url is undefined", () => {
    expect(getWhitelistMatch(undefined, { whitelist: ["github.com"] })).toBeNull();
  });
});

describe("getUrlTimeoutRuleMatch", () => {
  const RULES = [
    { pattern: "slack.com", seconds: 5 },
    { pattern: "zoom.us", seconds: 10 },
  ];

  test("returns the matching rule", () => {
    expect(
      getUrlTimeoutRuleMatch("https://us02web.zoom.us/j/123", { urlTimeoutRules: RULES }),
    ).toEqual({ pattern: "zoom.us", seconds: 10 });
  });

  test("returns the first matching rule when several match", () => {
    const rules = [
      { pattern: "slack", seconds: 5 },
      { pattern: "slack.com", seconds: 30 },
    ];
    expect(getUrlTimeoutRuleMatch("https://app.slack.com/", { urlTimeoutRules: rules })).toEqual({
      pattern: "slack",
      seconds: 5,
    });
  });

  test("returns null when no rule matches", () => {
    expect(getUrlTimeoutRuleMatch("https://github.com", { urlTimeoutRules: RULES })).toBeNull();
  });

  test("returns null when there are no rules", () => {
    expect(getUrlTimeoutRuleMatch("https://app.slack.com", { urlTimeoutRules: [] })).toBeNull();
  });

  test("returns null for an undefined URL", () => {
    expect(getUrlTimeoutRuleMatch(undefined, { urlTimeoutRules: RULES })).toBeNull();
  });
});

describe("getTabLockStatus", () => {
  const defaultOptions = {
    filterAudio: false,
    filterGroupedTabs: false,
    lockedIds: [],
    lockedWindowIds: [],
    whitelist: [],
  };

  test("returns not locked for a normal tab", () => {
    expect(getTabLockStatus(createTab({ groupId: -1 }), defaultOptions)).toEqual({
      locked: false,
    });
  });

  test("locks a pinned tab", () => {
    expect(getTabLockStatus(createTab({ pinned: true }), defaultOptions)).toEqual({
      locked: true,
      reason: "pinned",
    });
  });

  test("locks an audible tab when filterAudio is enabled", () => {
    expect(
      getTabLockStatus(createTab({ audible: true }), { ...defaultOptions, filterAudio: true }),
    ).toEqual({ locked: true, reason: "audible" });
  });

  test("does not lock an audible tab when filterAudio is disabled", () => {
    expect(
      getTabLockStatus(createTab({ audible: true, groupId: -1 }), {
        ...defaultOptions,
        filterAudio: false,
      }),
    ).toEqual({ locked: false });
  });

  test("locks a grouped tab when filterGroupedTabs is enabled", () => {
    // groupId > 0 means the tab is in a group
    expect(
      getTabLockStatus(createTab({ groupId: 2 }), {
        ...defaultOptions,
        filterGroupedTabs: true,
      }),
    ).toEqual({ locked: true, reason: "grouped" });
  });

  test("does not lock a grouped tab when filterGroupedTabs is disabled", () => {
    expect(
      getTabLockStatus(createTab({ groupId: 2 }), {
        ...defaultOptions,
        filterGroupedTabs: false,
      }),
    ).toEqual({ locked: false });
  });

  test("locks a tab whose URL matches the whitelist", () => {
    expect(
      getTabLockStatus(createTab({ groupId: -1, url: "https://www.github.com" }), {
        ...defaultOptions,
        whitelist: ["github.com"],
      }),
    ).toEqual({ locked: true, reason: "whitelist", whitelistMatch: "github.com" });
  });

  test("locks a tab whose ID is in lockedIds", () => {
    expect(
      getTabLockStatus(createTab({ groupId: -1, id: 42 }), {
        ...defaultOptions,
        lockedIds: [42],
      }),
    ).toEqual({ locked: true, reason: "manual" });
  });

  test("locks a tab whose windowId is in lockedWindowIds", () => {
    expect(
      getTabLockStatus(createTab({ groupId: -1, windowId: 7 }), {
        ...defaultOptions,
        lockedWindowIds: [7],
      }),
    ).toEqual({ locked: true, reason: "window" });
  });

  test("pinned takes priority over audible", () => {
    expect(
      getTabLockStatus(createTab({ pinned: true, audible: true }), {
        ...defaultOptions,
        filterAudio: true,
      }),
    ).toEqual({ locked: true, reason: "pinned" });
  });
});

describe("makeTabPersistKey", () => {
  test("returns index::url when both are present", () => {
    expect(makeTabPersistKey(createTab({ index: 45, url: "https://www.github.com" }))).toBe(
      "45::https://www.github.com",
    );
  });

  test("falls back to url alone when index is absent", () => {
    expect(makeTabPersistKey(createTab({ index: undefined, url: "https://www.github.com" }))).toBe(
      "https://www.github.com",
    );
  });

  test("returns undefined when url is absent and index is absent", () => {
    expect(makeTabPersistKey(createTab({ index: undefined, url: undefined }))).toBeUndefined();
  });
});

describe("getURLPositionFilterByWrangleOption", () => {
  test("should return function that always returns -1", () => {
    const filterFunction = getURLPositionFilterByWrangleOption([], "withDupes");
    expect(filterFunction).not.toBeNull();
    expect(filterFunction(createTab({ url: "http://www.test.com" }))).toBe(-1);
  });

  test("should return function that will return the tab position by exact URL match", () => {
    const filterFunction = getURLPositionFilterByWrangleOption([], "exactURLMatch");
    expect(filterFunction).not.toBeNull();
    expect(filterFunction(createTab({ url: "http://www.test.com" }))).toBe(-1);
  });

  test("should return function that will return the tab position by hostname and title", () => {
    const filterFunction = getURLPositionFilterByWrangleOption([], "hostnameAndTitleMatch");
    expect(filterFunction).not.toBeNull();
    expect(filterFunction(createTab({ url: "http://www.test.com", title: "test" }))).toBe(-1);
  });
});

describe("getTabIdsOlderThan", () => {
  test("returns empty set for empty tabTimes", () => {
    expect(getTabIdsOlderThan({}, 1000)).toEqual(new Set());
  });

  test("returns all IDs when all tabs are older than time", () => {
    const now = Date.now();
    expect(getTabIdsOlderThan({ "1": now - 2000, "2": now - 3000 }, now - 1000)).toEqual(
      new Set([1, 2]),
    );
  });
  test("returns tab IDs when time is zero", () => {
    const now = Date.now();
    expect(getTabIdsOlderThan({ "1": now, "2": now }, 0)).toEqual(new Set([1, 2]));
  });
});

describe("shouldFreezeActiveTabTimer", () => {
  test("returns true when timeRemaining is at or beyond twice the check interval", () => {
    expect(shouldFreezeActiveTabTimer(10)).toBe(true);
  });

  test("returns false when timeRemaining is less than twice the check interval", () => {
    expect(shouldFreezeActiveTabTimer(9)).toBe(false);
  });
});

describe("findTabsToCloseCandidates", () => {
  const OLD_TIME = 0; // always older than any real cutOff

  function mockSettings({
    minTabs = 2,
    stayOpen = 60_000,
    urlTimeoutRules = [] as Array<{ pattern: string; seconds: number }>,
  } = {}) {
    settings.get = jest.fn().mockImplementation((key: string) => {
      switch (key) {
        case "minTabs":
          return minTabs;
        case "filterAudio":
          return false;
        case "filterGroupedTabs":
          return false;
        case "lockedIds":
          return [];
        case "lockedWindowIds":
          return [];
        case "urlTimeoutRules":
          return urlTimeoutRules;
        case "whitelist":
          return [];
        default:
          return undefined;
      }
    });
    jest.spyOn(settings, "stayOpen").mockReturnValue(stayOpen);
  }

  test("returns [] when total tabs does not exceed minTabs", () => {
    mockSettings({ minTabs: 3 });
    const tabs = [createTab({ id: 1 }), createTab({ id: 2 }), createTab({ id: 3 })];
    expect(
      findTabsToCloseCandidates({ "1": OLD_TIME, "2": OLD_TIME, "3": OLD_TIME }, tabs),
    ).toEqual([]);
  });

  test("returns [] when no tabs are old enough", () => {
    mockSettings({ minTabs: 1 });
    const now = Date.now();
    const tabs = [createTab({ id: 1 }), createTab({ id: 2 })];
    expect(findTabsToCloseCandidates({ "1": now, "2": now }, tabs)).toEqual([]);
  });

  test("returns old closable tabs when above minTabs", () => {
    mockSettings({ minTabs: 1 });
    const oldTab = createTab({ id: 1, groupId: -1 });
    const freshTab = createTab({ id: 2 });
    expect(
      findTabsToCloseCandidates({ "1": OLD_TIME, "2": Date.now() }, [oldTab, freshTab]),
    ).toEqual([oldTab]);
  });

  test("limits results so total tabs does not fall below minTabs", () => {
    mockSettings({ minTabs: 2 });
    const tabs = [
      createTab({ id: 1, groupId: -1 }),
      createTab({ id: 2, groupId: -1 }),
      createTab({ id: 3, groupId: -1 }),
      createTab({ id: 4, groupId: -1 }),
    ];
    // 4 tabs, minTabs=2 → at most 2 may be closed
    const result = findTabsToCloseCandidates(
      { "1": OLD_TIME, "2": OLD_TIME, "3": OLD_TIME, "4": OLD_TIME },
      tabs,
    );
    expect(result).toHaveLength(2);
  });

  test("includes active tabs in candidates when their timer has expired", () => {
    // Active tabs in non-focused windows have expired tabTimes and should be closable.
    // The last-focused-window active tab is protected by background.ts refreshing its tabTime
    // (making it appear fresh here), not by excluding active tabs from candidates.
    mockSettings({ minTabs: 1 });
    const activeOldTab = createTab({ id: 1, active: true });
    const inactiveOldTab = createTab({ id: 2, groupId: -1 });
    const freshTab = createTab({ id: 3 });
    expect(
      findTabsToCloseCandidates({ "1": OLD_TIME, "2": OLD_TIME, "3": Date.now() }, [
        activeOldTab,
        inactiveOldTab,
        freshTab,
      ]),
    ).toEqual([activeOldTab, inactiveOldTab]);
  });

  test("excludes locked (pinned) tabs from candidates", () => {
    mockSettings({ minTabs: 1 });
    const pinnedOldTab = createTab({ id: 1, pinned: true });
    const normalOldTab = createTab({ id: 2, groupId: -1 });
    const freshTab = createTab({ id: 3 });
    expect(
      findTabsToCloseCandidates({ "1": OLD_TIME, "2": OLD_TIME, "3": Date.now() }, [
        pinnedOldTab,
        normalOldTab,
        freshTab,
      ]),
    ).toEqual([normalOldTab]);
  });

  test("sorts candidates by lastAccessed ascending (oldest first)", () => {
    mockSettings({ minTabs: 1 });
    const olderTab = createTab({ id: 1, lastAccessed: 100, groupId: -1 });
    const newerTab = createTab({ id: 2, lastAccessed: 200, groupId: -1 });
    const freshTab = createTab({ id: 3 });
    // Pass newerTab first to ensure sorting is applied, not array order
    const result = findTabsToCloseCandidates({ "1": OLD_TIME, "2": OLD_TIME, "3": Date.now() }, [
      newerTab,
      olderTab,
      freshTab,
    ]);
    expect(result.map((t) => t.id)).toEqual([1, 2]);
  });

  describe("urlTimeoutRules", () => {
    const SLACK_URL = "https://app.slack.com/ssb/redirect?x=1";
    const RULES = [{ pattern: "slack.com", seconds: 5 }];

    test("closes a rule-matched tab once its own (shorter) timeout expires", () => {
      mockSettings({ minTabs: 1, stayOpen: 60_000, urlTimeoutRules: RULES });
      const now = Date.now();
      // 10s old: past the 5s rule but well within the 60s global timeout.
      const slackTab = createTab({ id: 1, groupId: -1, url: SLACK_URL });
      const otherTab = createTab({ id: 2, groupId: -1 });
      expect(
        findTabsToCloseCandidates({ "1": now - 10_000, "2": now - 10_000 }, [slackTab, otherTab]),
      ).toEqual([slackTab]);
    });

    test("keeps a rule-matched tab open while its own timeout has not expired", () => {
      mockSettings({ minTabs: 1, stayOpen: 60_000, urlTimeoutRules: RULES });
      const now = Date.now();
      const slackTab = createTab({ id: 1, groupId: -1, url: SLACK_URL });
      const otherTab = createTab({ id: 2, groupId: -1 });
      expect(
        findTabsToCloseCandidates({ "1": now - 2_000, "2": now - 2_000 }, [slackTab, otherTab]),
      ).toEqual([]);
    });

    test("closes rule-matched tabs even when minTabs would otherwise hold them open", () => {
      mockSettings({ minTabs: 20, urlTimeoutRules: RULES });
      const slackTab = createTab({ id: 1, groupId: -1, url: SLACK_URL });
      const otherTab = createTab({ id: 2, groupId: -1 });
      expect(
        findTabsToCloseCandidates({ "1": OLD_TIME, "2": OLD_TIME }, [slackTab, otherTab]),
      ).toEqual([slackTab]);
    });

    test("enforces minTabs against the tabs remaining after rule-matched tabs close", () => {
      // 3 unlocked tabs, one of which is rule-matched and expiring. minTabs=2 → after the slack
      // tab closes only 2 remain, so no default tab may close.
      mockSettings({ minTabs: 2, urlTimeoutRules: RULES });
      const slackTab = createTab({ id: 1, groupId: -1, url: SLACK_URL });
      const oldTab1 = createTab({ id: 2, groupId: -1 });
      const oldTab2 = createTab({ id: 3, groupId: -1 });
      expect(
        findTabsToCloseCandidates({ "1": OLD_TIME, "2": OLD_TIME, "3": OLD_TIME }, [
          slackTab,
          oldTab1,
          oldTab2,
        ]),
      ).toEqual([slackTab]);
    });

    test("does not close a rule-matched tab that is locked", () => {
      mockSettings({ minTabs: 1, urlTimeoutRules: RULES });
      const pinnedSlackTab = createTab({ id: 1, groupId: -1, pinned: true, url: SLACK_URL });
      const otherTab = createTab({ id: 2, groupId: -1 });
      expect(
        findTabsToCloseCandidates({ "1": OLD_TIME, "2": Date.now() }, [pinnedSlackTab, otherTab]),
      ).toEqual([]);
    });

    test("does not close a rule-matched tab with no recorded time", () => {
      mockSettings({ minTabs: 1, urlTimeoutRules: RULES });
      const slackTab = createTab({ id: 1, groupId: -1, url: SLACK_URL });
      const otherTab = createTab({ id: 2, groupId: -1 });
      expect(findTabsToCloseCandidates({ "2": Date.now() }, [slackTab, otherTab])).toEqual([]);
    });
  });

  test("active tab counts toward minTabs total and can itself be closed", () => {
    // 3 non-locked tabs, minTabs=2 → only 1 may close.
    // The active tab counts toward the total and is itself a candidate (its tabTime would be
    // fresh if it were the last-focused-window active tab, which is not simulated here).
    mockSettings({ minTabs: 2 });
    const activeTab = createTab({ id: 1, active: true });
    const oldTab1 = createTab({ id: 2, groupId: -1 });
    const oldTab2 = createTab({ id: 3, groupId: -1 });
    const result = findTabsToCloseCandidates({ "1": OLD_TIME, "2": OLD_TIME, "3": OLD_TIME }, [
      activeTab,
      oldTab1,
      oldTab2,
    ]);
    expect(result).toHaveLength(1);
  });

  test("closes active tab that is the last remaining tab in a non-focused window (issue #579)", () => {
    // Regression: active tabs were unconditionally excluded from candidates, so a window's last
    // tab would stall at 00:00 and never close. The active tab in the last-focused window is
    // protected by background.ts keeping its tabTime fresh — not by this function.
    mockSettings({ minTabs: 0 });
    const activeOldTab = createTab({ id: 1, active: true });
    expect(findTabsToCloseCandidates({ "1": OLD_TIME }, [activeOldTab])).toEqual([activeOldTab]);
  });

  test("locked tabs do not count toward minTabs total", () => {
    // 4 tabs: 2 pinned (locked) + 1 active + 1 old closable. minTabs=2.
    // Non-locked count = 2. 2 - 2 = 0 → nothing should be closed.
    // If locked tabs were mistakenly counted (tabs.length=4), 4 - 2 = 2 would allow 1 closure.
    mockSettings({ minTabs: 2 });
    const pinnedTab1 = createTab({ id: 1, pinned: true });
    const pinnedTab2 = createTab({ id: 2, pinned: true });
    const activeTab = createTab({ id: 3, active: true });
    const oldTab = createTab({ id: 4, groupId: -1 });
    const result = findTabsToCloseCandidates(
      { "1": OLD_TIME, "2": OLD_TIME, "3": OLD_TIME, "4": OLD_TIME },
      [pinnedTab1, pinnedTab2, activeTab, oldTab],
    );
    expect(result).toHaveLength(0);
  });
});

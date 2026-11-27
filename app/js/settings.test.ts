import Settings from "./settings";

describe("settings", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    Settings.init();
  });

  test("sets maxTabs to 1000", () => {
    Settings.set("maxTabs", 1000);
    expect(Settings.get("maxTabs")).toBe(1000);
    expect(chrome.storage.sync.set).toHaveBeenCalledTimes(1);
  });

  test("sets maxTabs to 1", () => {
    Settings.set("maxTabs", 1);
    expect(Settings.get("maxTabs")).toBe(1);
    expect(chrome.storage.sync.set).toHaveBeenCalledTimes(1);
  });

  test("throws an exception when maxTabs is < 1", () => {
    expect(() => Settings.set("maxTabs", 0)).toThrowError();
  });

  test("throws an exception when maxTabs would exceed browser quota", () => {
    expect(() => Settings.set("maxTabs", 10000)).toThrowError();
  });

  describe("urlTimeoutRules", () => {
    test("sets valid rules", () => {
      const rules = [{ pattern: "slack.com", seconds: 5 }];
      Settings.set("urlTimeoutRules", rules);
      expect(Settings.get("urlTimeoutRules")).toEqual(rules);
      expect(chrome.storage.sync.set).toHaveBeenCalledTimes(1);
    });

    test("throws when a rule has an empty pattern", () => {
      expect(() => Settings.set("urlTimeoutRules", [{ pattern: "  ", seconds: 5 }])).toThrowError();
    });

    test("throws when a rule has a non-positive timeout", () => {
      expect(() =>
        Settings.set("urlTimeoutRules", [{ pattern: "slack.com", seconds: 0 }]),
      ).toThrowError();
    });
  });

  describe("stayOpenForUrl", () => {
    test("uses the matching rule's timeout", () => {
      Settings.set("minutesInactive", 60);
      Settings.set("secondsInactive", 0);
      Settings.set("urlTimeoutRules", [{ pattern: "slack.com", seconds: 5 }]);
      expect(Settings.stayOpenForUrl("https://app.slack.com/ssb/redirect")).toBe(5_000);
    });

    test("falls back to the global timeout when no rule matches", () => {
      Settings.set("minutesInactive", 60);
      Settings.set("secondsInactive", 0);
      Settings.set("urlTimeoutRules", [{ pattern: "slack.com", seconds: 5 }]);
      expect(Settings.stayOpenForUrl("https://github.com")).toBe(60 * 60_000);
      expect(Settings.stayOpenForUrl(undefined)).toBe(60 * 60_000);
    });
  });
});

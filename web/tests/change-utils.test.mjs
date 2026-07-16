import assert from "node:assert/strict";
import test from "node:test";
import { MOCK_CHANGES } from "../app/change-source.ts";
import { filterChanges, groupChangesByDate, summarizeChanges } from "../app/change-utils.ts";

test("combines project, source, environment, and risk filters", () => {
  const result = filterChanges(MOCK_CHANGES, {
    project: "支付平台",
    range: "30d",
    keyword: "",
    sourceTypes: ["config"],
    environments: ["production"],
    risks: ["high"],
    statuses: [],
  });
  assert.ok(result.length > 0);
  assert.ok(result.every((item) => item.project === "支付平台"));
  assert.ok(result.every((item) => item.sourceType === "config"));
});

test("includes records from the selected environment independently", () => {
  const result = filterChanges(MOCK_CHANGES, {
    project: "all",
    range: "30d",
    keyword: "",
    sourceTypes: [],
    environments: ["staging"],
    risks: [],
    statuses: [],
  });

  assert.ok(result.length > 0);
  assert.ok(result.some((item) => item.environment === "staging"));
});

test("excludes records outside the selected environment independently", () => {
  const result = filterChanges(MOCK_CHANGES, {
    project: "all",
    range: "30d",
    keyword: "",
    sourceTypes: [],
    environments: ["staging"],
    risks: [],
    statuses: [],
  });

  assert.ok(result.every((item) => item.environment === "staging"));
  assert.ok(!result.some((item) => item.environment === "production"));
});

test("includes records from the selected risk level independently", () => {
  const result = filterChanges(MOCK_CHANGES, {
    project: "all",
    range: "30d",
    keyword: "",
    sourceTypes: [],
    environments: [],
    risks: ["low"],
    statuses: [],
  });

  assert.ok(result.length > 0);
  assert.ok(result.some((item) => item.riskLevel === "low"));
});

test("excludes records outside the selected risk level independently", () => {
  const result = filterChanges(MOCK_CHANGES, {
    project: "all",
    range: "30d",
    keyword: "",
    sourceTypes: [],
    environments: [],
    risks: ["low"],
    statuses: [],
  });

  assert.ok(result.every((item) => item.riskLevel === "low"));
  assert.ok(!result.some((item) => item.riskLevel === "high"));
});

test("matches source-specific searchable text", () => {
  const result = filterChanges(MOCK_CHANGES, {
    project: "all",
    range: "30d",
    keyword: "wallet.channel.routing",
    sourceTypes: [], environments: [], risks: [], statuses: [],
  });
  assert.equal(result[0]?.sourceType, "config");
});

test("groups records in reverse chronological order", () => {
  const groups = groupChangesByDate(MOCK_CHANGES);
  assert.ok(groups.length >= 3);
  assert.ok(new Date(groups[0].records[0].occurredAt) >= new Date(groups.at(-1).records[0].occurredAt));
});

test("groups UTC and non-+08 timestamps by their Asia/Shanghai calendar day", () => {
  const records = [
    {
      ...MOCK_CHANGES[0],
      id: "shanghai-next-day",
      occurredAt: "2026-07-15T16:30:00Z",
    },
    {
      ...MOCK_CHANGES[0],
      id: "shanghai-same-day-newer",
      occurredAt: "2026-07-15T15:30:00Z",
    },
    {
      ...MOCK_CHANGES[0],
      id: "shanghai-same-day-older",
      occurredAt: "2026-07-16T00:15:00+09:00",
    },
  ];

  const groups = groupChangesByDate(records);

  assert.deepEqual(
    groups.map((group) => group.date),
    ["2026-07-16", "2026-07-15"],
  );
  assert.deepEqual(
    groups.map((group) => group.records.map((record) => record.id)),
    [["shanghai-next-day"], ["shanghai-same-day-newer", "shanghai-same-day-older"]],
  );
});

test("derives summary metrics from the filtered records", () => {
  const summary = summarizeChanges(MOCK_CHANGES);
  assert.equal(summary.total, MOCK_CHANGES.length);
  assert.equal(summary.highRisk, MOCK_CHANGES.filter((item) => item.riskLevel === "high").length);
  assert.equal(summary.failedOrRolledBack, MOCK_CHANGES.filter((item) => ["failed", "rolled_back"].includes(item.status)).length);
  assert.equal(
    summary.affectedServices,
    new Set(MOCK_CHANGES.map((item) => `${item.project}:${item.service}`)).size,
  );
});

test("filters records by status", () => {
  const result = filterChanges(MOCK_CHANGES, {
    project: "all",
    range: "30d",
    keyword: "",
    sourceTypes: [], environments: [], risks: [], statuses: ["rolled_back"],
  });
  assert.ok(result.length > 0);
  assert.ok(result.every((item) => item.status === "rolled_back"));
});

test("anchors date ranges to the newest record timestamp", () => {
  const newestTimestamp = Math.max(...MOCK_CHANGES.map((item) => new Date(item.occurredAt).getTime()));

  const ranges = [
    ["24h", 24 * 60 * 60 * 1_000],
    ["7d", 7 * 24 * 60 * 60 * 1_000],
  ];

  for (const [range, rangeMilliseconds] of ranges) {
    const result = filterChanges(MOCK_CHANGES, {
      project: "all",
      range,
      keyword: "",
      sourceTypes: [], environments: [], risks: [], statuses: [],
    });
    const expectedIds = MOCK_CHANGES
      .filter((item) => new Date(item.occurredAt).getTime() >= newestTimestamp - rangeMilliseconds)
      .map((item) => item.id);

    assert.deepEqual(result.map((item) => item.id), expectedIds);
  }
});

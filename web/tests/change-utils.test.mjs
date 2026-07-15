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

test("derives summary metrics from the filtered records", () => {
  const summary = summarizeChanges(MOCK_CHANGES);
  assert.equal(summary.total, MOCK_CHANGES.length);
  assert.equal(summary.highRisk, MOCK_CHANGES.filter((item) => item.riskLevel === "high").length);
  assert.equal(summary.failedOrRolledBack, MOCK_CHANGES.filter((item) => ["failed", "rolled_back"].includes(item.status)).length);
});

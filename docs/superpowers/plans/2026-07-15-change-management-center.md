# Change Management Center Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and publish a responsive, read-only Sites application that queries release, configuration, and database changes through one extensible adapter and presents them in a unified timeline with source-specific details.

**Architecture:** Add a standalone vinext Sites application under `web/` so the existing Python RCA service remains untouched. A typed `ChangeSourceAdapter` provides normalized records; one client page owns query state and delegates filtering, timeline rendering, and source-specific detail rendering to focused components.

**Tech Stack:** vinext, React 19, TypeScript 5.9, CSS, Node test runner, Cloudflare Workers/Sites

## Global Constraints

- The product is read-only; it must not create, approve, execute, roll back, or delete changes.
- The main view is a unified reverse-chronological timeline for release, configuration, and database records.
- The first version uses realistic example data and accesses it only through `ChangeSourceAdapter`.
- Filters must cover project, time range, keyword, source type, environment, risk, and status.
- Details must combine common fields with strict source-specific fields.
- Source type, status, and risk must have text labels and cannot rely on color alone.
- The UI must work at desktop, tablet, and mobile widths without horizontal page scrolling.
- The final site must remove all starter preview content and `react-loading-skeleton`.
- The deployment output must remain Cloudflare Worker-compatible ESM using the starter `sites()` Vite plugin.

---

## File Structure

- `web/app/change-source.ts`: normalized types, query contract, realistic records, and mock adapter.
- `web/app/change-utils.ts`: deterministic filter, grouping, date-range, and summary functions.
- `web/app/components/SourceMark.tsx`: accessible text-and-CSS source marks without authored SVG artwork.
- `web/app/components/ChangeFilters.tsx`: project, time, search, and faceted filter controls.
- `web/app/components/ChangeTimeline.tsx`: grouped timeline and keyboard-operable records.
- `web/app/components/ChangeDetailDrawer.tsx`: modal drawer, focus behavior, common details, and source plugins.
- `web/app/ChangeManagementPage.tsx`: adapter query lifecycle and page composition.
- `web/app/page.tsx`: route metadata and page entry.
- `web/app/layout.tsx`: product metadata and dynamic social metadata.
- `web/app/globals.css`: full visual system, responsive layout, drawer, loading, empty, and error states.
- `web/tests/change-utils.test.mjs`: pure query and summary coverage.
- `web/tests/rendered-html.test.mjs`: production render, product copy, semantics, and starter-removal checks.
- `web/public/og.png`: bespoke product social card generated after the UI copy and palette are stable.

### Task 1: Scaffold the Sites App and Build the Data Contract

**Files:**
- Create: `web/` from the bundled vinext starter
- Create: `web/app/change-source.ts`
- Create: `web/app/change-utils.ts`
- Create: `web/tests/change-utils.test.mjs`
- Modify: `web/package.json`

**Interfaces:**
- Produces: `ChangeRecord`, `ChangeQuery`, `ChangeSearchResult`, `ChangeSourceAdapter`, `mockChangeSourceAdapter`
- Produces: `filterChanges(records, query)`, `groupChangesByDate(records)`, `summarizeChanges(records)`

- [ ] **Step 1: Initialize the isolated web surface**

Run the bundled Sites initializer with `$(git rev-parse --show-toplevel)/web` as its target so execution stays inside the active isolated worktree. Retain the install session until `npm ci` completes. When this task runs in a delegated/background thread, do not open a browser preview; after Task 1 review passes, the visible primary thread starts `npm run dev`, retains that session, and opens the exact Local URL once in Codex.

- [ ] **Step 2: Write failing query tests**

Create `web/tests/change-utils.test.mjs` with concrete fixtures covering source, project, environment, risk, status, keyword, and date filters:

```js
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
```

- [ ] **Step 3: Run the tests and verify the red state**

Run: `cd web && NODE_OPTIONS=--experimental-strip-types node --test tests/change-utils.test.mjs`

Expected: FAIL because `app/change-source.ts` and `app/change-utils.ts` do not exist.

- [ ] **Step 4: Implement normalized records and the adapter**

Define strict discriminated unions in `web/app/change-source.ts`:

```ts
export type ChangeSourceType = "release" | "config" | "database";
export type ChangeStatus = "success" | "in_progress" | "failed" | "rolled_back";
export type RiskLevel = "high" | "medium" | "low";
export type Environment = "production" | "staging" | "test";
export type TimeRange = "24h" | "7d" | "30d";

export interface ChangeQuery {
  project: string;
  range: TimeRange;
  keyword: string;
  sourceTypes: ChangeSourceType[];
  environments: Environment[];
  risks: RiskLevel[];
  statuses: ChangeStatus[];
}

export interface ChangeRecordBase {
  id: string;
  sourceType: ChangeSourceType;
  sourceName: string;
  project: string;
  service: string;
  environment: Environment;
  title: string;
  summary: string;
  occurredAt: string;
  operator: string;
  status: ChangeStatus;
  riskLevel: RiskLevel;
  affectedResources: string[];
  sourceRef: string;
}

export type ChangeRecord =
  | (ChangeRecordBase & { sourceType: "release"; details: ReleaseDetails })
  | (ChangeRecordBase & { sourceType: "config"; details: ConfigDetails })
  | (ChangeRecordBase & { sourceType: "database"; details: DatabaseDetails });

export interface ChangeSearchResult {
  records: ChangeRecord[];
  syncedAt: string;
  sourceHealth: Record<ChangeSourceType, "healthy" | "unavailable">;
}

export interface ChangeSourceAdapter {
  search(query: ChangeQuery): Promise<ChangeSearchResult>;
}
```

Create at least 12 realistic records across three projects, all three source types, all environments, all statuses, and all risk levels. Use a fixed base date close to the current product scenario so test output is deterministic. Implement `mockChangeSourceAdapter.search(query)` with an approximately 350 ms delay and `filterChanges` delegation.

Set `web/package.json` to run both test files with type stripping after every production build:

```json
"test": "npm run build && NODE_OPTIONS=--experimental-strip-types node --test tests/*.test.mjs"
```

- [ ] **Step 5: Implement deterministic utilities**

In `web/app/change-utils.ts`, implement `filterChanges`, `groupChangesByDate`, and `summarizeChanges`. Keyword matching must include common text plus version, config key, database, schema, object, and SQL summary fields. Date range calculation must use the newest record timestamp as the mock data clock so sample results do not expire.

- [ ] **Step 6: Run the tests and verify the green state**

Run: `cd web && NODE_OPTIONS=--experimental-strip-types node --test tests/change-utils.test.mjs`

Expected: 4 tests pass.

- [ ] **Step 7: Commit the data slice**

```bash
git add web/package.json web/package-lock.json web/app/change-source.ts web/app/change-utils.ts web/tests/change-utils.test.mjs
git commit -m "feat: add unified change data contract"
```

### Task 2: Build the Unified Timeline Experience

**Files:**
- Create: `web/app/components/SourceMark.tsx`
- Create: `web/app/components/ChangeFilters.tsx`
- Create: `web/app/components/ChangeTimeline.tsx`
- Create: `web/app/components/ChangeDetailDrawer.tsx`
- Create: `web/app/ChangeManagementPage.tsx`
- Modify: `web/app/page.tsx`
- Modify: `web/tests/rendered-html.test.mjs`

**Interfaces:**
- Consumes: `ChangeQuery`, `ChangeRecord`, `ChangeSearchResult`, `ChangeSourceAdapter`, `mockChangeSourceAdapter`
- Produces: `ChangeManagementPage({ adapter? })`, `ChangeFilters`, `ChangeTimeline`, `ChangeDetailDrawer`

- [ ] **Step 1: Replace the starter render test with product expectations**

Update `web/tests/rendered-html.test.mjs` to build and render the Worker, then assert status 200, the title “变更中心 · OpsPilot”, landmark labels “主导航” and “变更查询”, filter labels, loading region semantics, and absence of `codex-preview`, “Your site is taking shape”, and `_sites-preview` imports.

- [ ] **Step 2: Run the render test and verify the red state**

Run: `cd web && npm run build && node --test tests/rendered-html.test.mjs`

Expected: FAIL because the starter page still renders.

- [ ] **Step 3: Build focused controls and timeline components**

Implement `ChangeFilters` as controlled inputs with this contract:

```ts
interface ChangeFiltersProps {
  query: ChangeQuery;
  projects: string[];
  resultCount: number;
  onChange(next: ChangeQuery): void;
  onReset(): void;
}
```

Implement `ChangeTimeline` with grouped `<section>` and `<ol>` elements. Each item must be a full-width `<button>` with an accessible label containing source, title, project, status, and time. Render status, risk, environment, source, and operator as visible text.

- [ ] **Step 4: Build the accessible detail drawer and source plugins**

Implement `ChangeDetailDrawer` as `role="dialog"`, `aria-modal="true"`, labelled by its title. On open, focus the close button; trap Tab between drawer controls; close on Escape; restore focus to the triggering timeline record. Use exhaustive source-type switching so release, config, and database records render the exact detail fields from the design.

- [ ] **Step 5: Compose the page and query lifecycle**

`ChangeManagementPage` must own `query`, `result`, `loading`, `error`, and `selectedRecord`. Query through the adapter after every filter change, ignore stale responses with an effect cleanup flag, and provide loading, empty, full-error, and partial-source-warning states. Derive summary cards only from `result.records`.

- [ ] **Step 6: Remove disposable starter infrastructure**

Delete `web/app/_sites-preview/`, remove `react-loading-skeleton` from `web/package.json`, refresh `web/package-lock.json` with `npm install --package-lock-only --ignore-scripts`, remove the `codex-preview` metadata marker, and replace `web/app/page.tsx` with the real page entry.

- [ ] **Step 7: Run render and data tests**

Run: `cd web && npm test`

Expected: production build succeeds and all Node tests pass.

- [ ] **Step 8: Commit the functional UI slice**

```bash
git add web/app web/tests web/package.json web/package-lock.json
git commit -m "feat: build unified change timeline"
```

### Task 3: Apply the Product Visual System and Responsive Behavior

**Files:**
- Modify: `web/app/globals.css`
- Modify: `web/app/layout.tsx`
- Modify: `web/app/ChangeManagementPage.tsx`
- Modify: `web/tests/rendered-html.test.mjs`

**Interfaces:**
- Consumes: the semantic class names emitted by Task 2.
- Produces: responsive desktop, tablet, and mobile UI with accessible focus and motion behavior.

- [ ] **Step 1: Add structural style assertions**

Extend the render test to assert presence of `change-shell`, `sidebar`, `change-timeline`, `detail-drawer`, and `aria-live`. Add source-level assertions that `globals.css` contains breakpoints at 1100 px and 720 px, `:focus-visible`, and `prefers-reduced-motion`.

- [ ] **Step 2: Run the render test and verify the red state**

Run: `cd web && npm run build && node --test tests/rendered-html.test.mjs`

Expected: FAIL because the product stylesheet and responsive hooks are incomplete.

- [ ] **Step 3: Implement the full visual system**

Use CSS custom properties for neutral surfaces, navy navigation, blue release, violet configuration, amber database, green success, red failure, and risk colors. Implement a 232 px desktop sidebar, a fluid main canvas, compact metric cards, a vertical timeline rail, restrained badges, a 520 px detail drawer, skeleton blocks, empty/error panels, and visible keyboard focus.

- [ ] **Step 4: Implement responsive and reduced-motion behavior**

At 1100 px, compress the sidebar and allow summary/filter wrapping. At 720 px, replace the sidebar with a horizontal mobile header, use one-column metrics, simplify timeline metadata, make controls at least 44 px tall, and make the drawer full width. Disable drawer and skeleton animations under `prefers-reduced-motion: reduce`.

- [ ] **Step 5: Finalize product metadata**

Set the root language to `zh-CN`, title to `变更中心 · OpsPilot`, and description to `统一查询发布、配置和数据库变更，快速还原每一次生产变化。`. Configure Open Graph and X card metadata only after Task 4 provides a validated image.

- [ ] **Step 6: Run tests and build**

Run: `cd web && npm test`

Expected: build and all tests pass.

- [ ] **Step 7: Commit the visual slice**

```bash
git add web/app web/tests
git commit -m "feat: polish responsive change center"
```

### Task 4: Create the Social Preview and Complete the Product Audit

**Files:**
- Create: `web/public/og.png`
- Modify: `web/app/layout.tsx`
- Modify: `web/tests/rendered-html.test.mjs`

**Interfaces:**
- Produces: validated 1200×630 product social card and absolute request-host metadata.

- [ ] **Step 1: Generate one cohesive social card**

Use the image generation skill once with the stable product brief: an OpsPilot change-center landscape card, navy and off-white palette, three source motifs in blue/violet/amber, the Chinese title `统一变更中心`, the supporting line `发布 · 配置 · 数据库`, and no browser chrome or invented product claims.

- [ ] **Step 2: Inspect and validate the generated card**

Check the saved image at original detail. Confirm the two required text lines are correct and legible, no extra text is invented, and the composition matches the implemented palette. Retry once only if unusable; otherwise omit social image metadata.

- [ ] **Step 3: Wire dynamic absolute metadata**

Save the validated asset as `web/public/og.png`. In `layout.tsx`, derive an absolute base URL from incoming request headers and emit Open Graph and X image metadata for `/og.png`.

- [ ] **Step 4: Add metadata assertions and run the full verification**

Assert the rendered HTML includes the site-specific title, description, `og:image`, and `twitter:card`, with no starter metadata. Run:

```bash
cd web
npm test
npm run lint
```

Expected: build succeeds, all tests pass, and ESLint exits 0.

- [ ] **Step 5: Audit every acceptance criterion**

Inspect the implemented types and fixtures for three sources, three environments, four statuses, and three risk levels. Confirm the adapter is the only data entry point, the UI contains no write operation, each source has dedicated details, the page has empty/error/partial states, and responsive CSS covers desktop/tablet/mobile.

- [ ] **Step 6: Commit the completed site**

```bash
git add web
git commit -m "feat: complete change management center"
```

### Task 5: Publish and Verify the Sites Deployment

**Files:**
- Inspect: `web/.openai/hosting.json`
- Inspect: the packaged deployment bundle

**Interfaces:**
- Consumes: successful production build from Task 4.
- Produces: accessible private Sites URL.

- [ ] **Step 1: Read and follow the sites-hosting skill**

Package the `web/` site using the bundled Sites packaging helper without altering the working application.

- [ ] **Step 2: Deploy the packaged site**

Use the Sites deployment capability, preserve the private visibility default, and record the returned URL.

- [ ] **Step 3: Verify deployment evidence**

Confirm the deployment reports success and the returned page URL is available. Stop the retained development server only after hosting finishes.

- [ ] **Step 4: Complete the goal**

Reconcile the implementation against all ten acceptance criteria in the design document. Only after every criterion has direct evidence, mark the active goal complete and report the deployed URL as the primary deliverable.

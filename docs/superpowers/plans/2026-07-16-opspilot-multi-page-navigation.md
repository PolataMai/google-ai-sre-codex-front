# OpsPilot Multi-page Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the OpsPilot sidebar into working navigation and deliver five directly addressable, read-only product pages.

**Architecture:** A shared server-rendered `AppShell` owns the brand, account panel, semantic navigation, and active-route state. Each route supplies a focused page body; realistic typed fixture data lives in one module so it can later be replaced by API adapters without changing presentation components. The existing client-side change center is preserved as the `/changes` route body.

**Tech Stack:** Next.js 16 App Router compatibility layer (vinext), React 19, TypeScript 5.9, CSS, Node test runner with happy-dom, Cloudflare Workers/Sites.

## Global Constraints

- Preserve the existing package manager, lockfile, vinext architecture, `.openai/hosting.json`, visual language, social card, and private hosting configuration.
- Use real links for `/`, `/incidents`, `/changes`, `/services`, and `/sources`.
- Keep all pages read-only and use realistic deterministic data dated 2026-07-16.
- Keep `ChangeSourceAdapter` as the extension point for release, configuration, and database change data.
- Do not add persistence, authentication flows, or new runtime dependencies.

---

## File Structure

- `web/app/components/AppShell.tsx`: shared brand, account, navigation, active-route state, and page frame.
- `web/app/operations-data.ts`: typed realistic overview, incident, service, and source-health records.
- `web/app/page.tsx`: overview route.
- `web/app/incidents/page.tsx`: incident investigation route.
- `web/app/changes/page.tsx`: existing change center route and route metadata.
- `web/app/services/page.tsx`: service catalog route.
- `web/app/sources/page.tsx`: source health route.
- `web/app/ChangeManagementPage.tsx`: change-center body only; shared shell moves out.
- `web/app/globals.css`: shared navigation links and companion page layouts.
- `web/tests/rendered-html.test.mjs`: route, link, active-state, metadata, and regression coverage.

### Task 1: Lock the navigation contract with failing tests

**Files:**
- Modify: `web/tests/rendered-html.test.mjs`

**Interfaces:**
- Consumes: the built worker default export with `fetch(request, env, ctx)`.
- Produces: `render(path = "/", headers = DEFAULT_RENDER_HEADERS)` test helper and route contract assertions.

- [ ] **Step 1: Make the render helper path-aware**

  Change the request construction to `new Request(new URL(path, "https://change-center.example"), { headers })` while preserving existing header tests.

- [ ] **Step 2: Add the failing route/navigation test**

  For each entry in the exact route table below, request the route, assert HTTP 200, assert its `<h1>`, assert all five `<a href>` destinations, and assert that only the matching anchor has `aria-current="page"`:

  ```js
  const ROUTES = [
    ["/", "运行概览"],
    ["/incidents", "事故调查"],
    ["/changes", "变更中心"],
    ["/services", "服务目录"],
    ["/sources", "数据源"],
  ];
  ```

- [ ] **Step 3: Move the existing change-center shell assertion to `/changes`**

  Keep all current form, loading, timeline, and metadata assertions, but request `/changes` instead of `/`.

- [ ] **Step 4: Run the test to verify RED**

  Run: `cd web && npm test -- --test-name-pattern="renders every primary route"`

  Expected: FAIL because `/incidents`, `/changes`, `/services`, and `/sources` are not implemented and sidebar entries are not anchors.

### Task 2: Build the shared shell and route skeletons

**Files:**
- Create: `web/app/components/AppShell.tsx`
- Create: `web/app/incidents/page.tsx`
- Create: `web/app/changes/page.tsx`
- Create: `web/app/services/page.tsx`
- Create: `web/app/sources/page.tsx`
- Modify: `web/app/page.tsx`
- Modify: `web/app/ChangeManagementPage.tsx`
- Modify: `web/app/globals.css`

**Interfaces:**
- Produces: `AppShell({ activePath, children }: { activePath: NavPath; children: ReactNode })`.
- Produces: `NavPath` union of `/`, `/incidents`, `/changes`, `/services`, and `/sources`.
- Consumes: `ChangeManagementPage` as the `/changes` page body.

- [ ] **Step 1: Implement semantic shared navigation**

  Define a constant navigation list in `AppShell.tsx`, render every entry as a Next `<Link>`, and set `aria-current="page"` on the link whose `href` equals `activePath`.

- [ ] **Step 2: Refactor the change center into the shared shell**

  Remove the sidebar and outer shell from `ChangeManagementPage`; retain `<main id="change-main">` and all existing query behavior. Wrap it with `<AppShell activePath="/changes">` in `web/app/changes/page.tsx`.

- [ ] **Step 3: Add minimal route bodies**

  Make `/` render `<h1>运行概览</h1>` and the other three companion pages render `<h1>` matching their navigation labels, each inside `AppShell` with the exact matching `activePath`.

- [ ] **Step 4: Adapt navigation CSS from list items to links**

  Move padding, color, active background, focus, and current-page marker rules from `.sidebar nav li` to `.sidebar nav a`; ensure each link has a block-level hit area and visible hover state.

- [ ] **Step 5: Run the focused test to verify GREEN**

  Run: `cd web && npm test -- --test-name-pattern="renders every primary route"`

  Expected: PASS for all five routes and navigation states.

- [ ] **Step 6: Commit the navigable skeleton**

  ```bash
  git add web/app web/tests/rendered-html.test.mjs
  git commit -m "feat: add OpsPilot multi-page navigation"
  ```

### Task 3: Add realistic typed operations data and complete page content

**Files:**
- Create: `web/app/operations-data.ts`
- Modify: `web/app/page.tsx`
- Modify: `web/app/incidents/page.tsx`
- Modify: `web/app/services/page.tsx`
- Modify: `web/app/sources/page.tsx`
- Modify: `web/app/globals.css`
- Modify: `web/tests/rendered-html.test.mjs`

**Interfaces:**
- Produces: `OVERVIEW_METRICS`, `RISK_TREND`, `RECENT_CHANGES`, `INCIDENTS`, `SERVICES`, and `SOURCE_CONNECTIONS` typed readonly arrays.
- Each route consumes only the exports needed for its cards/table and performs no data mutation.

- [ ] **Step 1: Add failing content assertions**

  Assert that overview includes `近 7 天变更` and `风险趋势`, incidents includes `INC-20260716-003` and `关联变更`, services includes `支付网关` and `健康度`, and sources includes `发布流水线` and `最近同步`.

- [ ] **Step 2: Run the content test to verify RED**

  Run: `cd web && npm test -- --test-name-pattern="shows realistic operational content"`

  Expected: FAIL because placeholder route bodies do not contain the required operational data.

- [ ] **Step 3: Define deterministic typed data**

  Add explicit TypeScript interfaces for overview metrics/trend points, incidents, services, and source connections. Populate them with fixed IDs, owners, environments, timestamps, health/status labels, and linked change IDs for 2026-07-16.

- [ ] **Step 4: Render the four complete companion pages**

  Use semantic sections, headings, definition lists, tables/lists, `<time dateTime>` elements, and text status badges. Overview shows four metrics, a seven-point CSS bar trend, recent changes, and attention items. The remaining routes show searchable-looking but read-only operational records without adding nonfunctional controls.

- [ ] **Step 5: Add responsive shared page styling**

  Add reusable `.operations-main`, `.page-header`, `.metric-grid`, `.panel-grid`, `.data-panel`, `.status-badge`, `.data-table`, and risk-trend rules. At narrow breakpoints, allow tables to scroll and cards to stack without changing existing change-center behavior.

- [ ] **Step 6: Run the content and full frontend tests to verify GREEN**

  Run: `cd web && npm test`

  Expected: all frontend tests PASS with no React warnings.

- [ ] **Step 7: Commit the complete pages**

  ```bash
  git add web/app web/tests/rendered-html.test.mjs
  git commit -m "feat: add OpsPilot operational views"
  ```

### Task 4: Validate, integrate, synchronize, and publish

**Files:**
- Modify if required by validation only: files changed in Tasks 1-3.

**Interfaces:**
- Consumes: complete five-route site and existing `.openai/hosting.json`.
- Produces: verified `main`, synchronized GitHub branch, and a successful private Sites deployment.

- [ ] **Step 1: Run all validation from a clean build**

  Run: `cd web && npm test && npm run lint`

  Expected: build succeeds, all Node tests pass, and ESLint reports zero errors.

- [ ] **Step 2: Run backend regression tests**

  Run: `uv run pytest -q`

  Expected: all Python tests pass.

- [ ] **Step 3: Review the diff and accessibility contract**

  Inspect `git diff main...HEAD`, confirm no unrelated files changed, all links have destinations, current state is on anchors, page headings are unique, and no placeholder controls were introduced.

- [ ] **Step 4: Merge the feature branch into `main` and re-run validation**

  Use a non-destructive fast-forward merge when possible, then repeat the frontend and backend validation commands on `main`.

- [ ] **Step 5: Push the verified main branch**

  Push `main` to `https://github.com/PolataMai/google-ai-sre-codex-front.git`; if the existing proxy requires it, use a one-command `http.postBuffer` override without changing repository configuration.

- [ ] **Step 6: Publish the existing Sites project privately**

  Follow `sites:sites-hosting`, preserve owner-only access, wait for successful deployment, and confirm each of the five public route URLs returns successfully.

/* eslint-disable react-hooks/refs -- the DOM harness passes an opaque focus-return ref to the drawer. */
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { act, createElement, Fragment, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";
import { ChangeManagementPage } from "../app/ChangeManagementPage.tsx";
import { ChangeDetailDrawer } from "../app/components/ChangeDetailDrawer.tsx";
import { MOCK_CHANGES } from "../app/change-source.ts";

const templateRoot = new URL("../", import.meta.url);
const previewRoot = new URL("../app/_sites-preview/", import.meta.url);

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
}

function installDom() {
  const window = new Window({ url: "http://localhost/" });
  const originals = new Map();
  const globals = {
    window,
    document: window.document,
    navigator: window.navigator,
    Node: window.Node,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    HTMLButtonElement: window.HTMLButtonElement,
    Event: window.Event,
    MouseEvent: window.MouseEvent,
    KeyboardEvent: window.KeyboardEvent,
    MutationObserver: window.MutationObserver,
    getComputedStyle: window.getComputedStyle.bind(window),
  };

  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }

  const container = window.document.createElement("div");
  window.document.body.append(container);

  return {
    container,
    window,
    restore() {
      window.close();
      for (const [name, descriptor] of originals) {
        if (descriptor) {
          Object.defineProperty(globalThis, name, descriptor);
        } else {
          Reflect.deleteProperty(globalThis, name);
        }
      }
    },
  };
}

async function mount(element) {
  const dom = installDom();
  const root = createRoot(dom.container);
  await act(async () => {
    root.render(element);
  });

  return {
    ...dom,
    async render(nextElement) {
      await act(async () => {
        root.render(nextElement);
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      dom.restore();
    },
  };
}

function searchResult(records, sourceHealth = {}) {
  return {
    records,
    syncedAt: "2026-07-15T09:35:00+08:00",
    sourceHealth: {
      release: "healthy",
      config: "healthy",
      database: "healthy",
      ...sourceHealth,
    },
  };
}

function DrawerHarness({ record, onClose = () => {} }) {
  const [open, setOpen] = useState(true);
  const triggerRef = useRef(null);

  return createElement(
    Fragment,
    null,
    createElement("aside", { className: "sidebar" }),
    createElement(
      "main",
      { id: "change-main" },
      createElement("button", { ref: triggerRef, type: "button" }, "打开详情"),
    ),
    open
      ? createElement(ChangeDetailDrawer, {
          record,
          returnFocusRef: triggerRef,
          onClose() {
            setOpen(false);
            onClose();
          },
        })
      : null,
  );
}

const DEFAULT_RENDER_HEADERS = {
  accept: "text/html",
  "x-forwarded-host": "changes.opspilot.example",
  "x-forwarded-proto": "https",
};

async function render(path = "/", headers = DEFAULT_RENDER_HEADERS) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(new URL(path, "https://change-center.example"), {
      headers,
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("malformed metadata headers fall back to safe absolute origins", async () => {
  const hostFallbackResponse = await render("/", {
    accept: "text/html",
    host: "safe.opspilot.example",
    "x-forwarded-host": "[",
    "x-forwarded-proto": "javascript",
  });
  assert.equal(hostFallbackResponse.status, 200);
  assert.match(
    await hostFallbackResponse.text(),
    /<meta property="og:image" content="https:\/\/safe\.opspilot\.example\/og\.png"\/>/i,
  );

  const localFallbackResponse = await render("/", {
    accept: "text/html",
    host: "attacker.example/path",
    "x-forwarded-host": "user@example.net",
    "x-forwarded-proto": "ftp",
  });
  assert.equal(localFallbackResponse.status, 200);
  const localFallbackHtml = await localFallbackResponse.text();
  assert.match(
    localFallbackHtml,
    /<meta property="og:image" content="http:\/\/localhost\/og\.png"\/>/i,
  );
  assert.doesNotMatch(localFallbackHtml, /attacker\.example|example\.net|ftp:/i);
});

test("server-renders the change management product shell", async () => {
  const response = await render("/changes");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>变更中心 · OpsPilot<\/title>/i);
  assert.match(
    html,
    /<meta name="description" content="统一查询发布、配置和数据库变更，快速还原每一次生产变化。"\/>/i,
  );
  assert.match(
    html,
    /<meta property="og:image" content="https:\/\/changes\.opspilot\.example\/og\.png"\/>/i,
  );
  assert.match(html, /<meta name="twitter:card" content="summary_large_image"\/>/i);
  assert.match(html, /class="change-shell"/i);
  assert.match(html, /class="sidebar"/i);
  assert.match(html, /<nav[^>]*aria-label="主导航"/i);
  assert.match(html, /<form[^>]*aria-label="变更查询"/i);
  assert.match(html, />项目</);
  assert.match(html, />时间范围</);
  assert.match(html, />关键词</);
  assert.match(html, />变更类型</);
  assert.match(html, />环境</);
  assert.match(html, />风险等级</);
  assert.match(html, />状态</);
  assert.match(html, /role="status"/i);
  assert.match(html, /aria-live="polite"/i);
  assert.match(html, /正在查询变更记录/);
  assert.doesNotMatch(
    html,
    /Create Next App|Generated by create next app|codex-preview|Your site is taking shape/i,
  );
});

test("renders every primary route with real links and one active destination", async () => {
  const routes = [
    ["/", "运行概览", "运行概览 · OpsPilot"],
    ["/incidents", "事故调查", "事故调查 · OpsPilot"],
    ["/changes", "变更中心", "变更中心 · OpsPilot"],
    ["/services", "服务目录", "服务目录 · OpsPilot"],
    ["/sources", "数据源", "数据源 · OpsPilot"],
  ];

  for (const [path, heading, pageTitle] of routes) {
    const response = await render(path);
    assert.equal(response.status, 200, `${path} should render successfully`);
    const html = await response.text();
    assert.match(html, new RegExp(`<h1[^>]*>${heading}</h1>`, "i"));
    assert.match(html, new RegExp(`<title>${pageTitle}</title>`, "i"));
    assert.match(html, new RegExp(`<meta property="og:title" content="${pageTitle}"`, "i"));
    assert.match(html, new RegExp(`<meta name="twitter:title" content="${pageTitle}"`, "i"));

    for (const [href] of routes) {
      assert.match(html, new RegExp(`<a[^>]*href="${href}"[^>]*>`, "i"));
    }

    const currentLinks = html.match(/<a[^>]*aria-current="page"[^>]*>/gi) ?? [];
    assert.equal(currentLinks.length, 1, `${path} should expose one current navigation link`);
    assert.match(currentLinks[0], new RegExp(`href="${path}"`, "i"));
  }
});

test("shows realistic operational content on every companion page", async () => {
  const expectations = [
    ["/", ["近 7 天变更", "风险趋势", "需要关注"]],
    ["/incidents", ["INC-20260716-003", "关联变更", "处理中"]],
    ["/services", ["支付网关", "健康度", "生产环境"]],
    ["/sources", ["发布流水线", "最近同步", "数据库审计"]],
  ];

  for (const [path, expectedContent] of expectations) {
    const response = await render(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    for (const content of expectedContent) {
      assert.match(html, new RegExp(content));
    }
  }
});

test("exposes risk trend values without relying on color and keeps summary data consistent", async () => {
  const overviewResponse = await render("/");
  const overviewHtml = await overviewResponse.text();
  assert.match(overviewHtml, /<table[^>]*aria-label="风险趋势明细"/i);
  assert.match(overviewHtml, /<th[^>]*>高风险<\/th>/i);
  assert.match(overviewHtml, /<th[^>]*>中风险<\/th>/i);
  assert.match(overviewHtml, /<th[^>]*>低风险<\/th>/i);
  assert.match(overviewHtml, /26 个健康 · 1 个降级 · 1 个观察/);
  assert.match(overviewHtml, /P1 0 个 · P2 2 个/);

  const incidentResponse = await render("/incidents");
  const incidentHtml = await incidentResponse.text();
  assert.match(incidentHtml, /<dd>100%<\/dd>/);
  assert.match(incidentHtml, /4 \/ 4 个事故关联变更/);

  const stylesheet = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(stylesheet, /\.risk-trend__bar span\[data-tone="critical"\][^{]*\{[^}]*repeating-linear-gradient/s);
  assert.match(stylesheet, /\.risk-trend__bar span\[data-tone="warning"\][^{]*\{[^}]*repeating-linear-gradient/s);
});

test("defines the structural hooks, metadata, and responsive accessibility contract", async () => {
  const [page, shell, timeline, drawer, layout, stylesheet] = await Promise.all([
    readFile(new URL("../app/ChangeManagementPage.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/AppShell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/ChangeTimeline.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/ChangeDetailDrawer.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(shell, /className="change-shell"/);
  assert.match(shell, /className="sidebar"/);
  assert.match(shell, /aria-current/);
  assert.match(shell, /<Link/);
  assert.match(page, /aria-live="polite"/);
  assert.match(timeline, /className="change-timeline"/);
  assert.match(drawer, /className="detail-drawer"/);
  assert.match(layout, /title: "变更中心 · OpsPilot"/);
  assert.match(layout, /description: "统一查询发布、配置和数据库变更，快速还原每一次生产变化。"/);
  assert.match(layout, /<html lang="zh-CN">/);
  assert.match(layout, /openGraph/);
  assert.match(layout, /twitter/);
  assert.match(stylesheet, /--sidebar-width:\s*232px/);
  assert.match(stylesheet, /--drawer-width:\s*520px/);
  assert.match(stylesheet, /--database:\s*#9a4f08/);
  assert.match(stylesheet, /\.change-filter__control input::placeholder\s*{[^}]*color:\s*var\(--text-muted\)/s);
  assert.match(stylesheet, /@media\s*\(max-width:\s*1100px\)/);
  assert.match(stylesheet, /@media\s*\(max-width:\s*720px\)/);
  assert.match(
    stylesheet,
    /\.change-filter__active button\s*\{[^}]*max-width:\s*100%;[^}]*overflow-wrap:\s*anywhere;/s,
  );
  assert.match(stylesheet, /min-height:\s*44px/);
  assert.match(stylesheet, /\.detail-drawer\s*{[^}]*width:\s*100%/s);
  assert.match(stylesheet, /:focus-visible/);
  assert.match(stylesheet, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(stylesheet, /animation:\s*none\s*!important/);
});

test("removes the disposable starter preview infrastructure", async () => {
  const [page, layout] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(page, /codex-preview|Your site is taking shape|_sites-preview/);
  assert.doesNotMatch(layout, /codex-preview|Your site is taking shape|_sites-preview/);
  await assert.rejects(access(previewRoot));
  await assert.rejects(access(new URL("public/_sites-preview", templateRoot)));
});

test("a failed refresh does not present stale result metadata as current", async () => {
  const requests = [];
  const adapter = {
    search(query) {
      const request = deferred();
      requests.push({ query, request });
      return request.promise;
    },
  };
  const mounted = await mount(createElement(ChangeManagementPage, { adapter }));

  try {
    assert.equal(requests.length, 1);
    await act(async () => {
      requests[0].request.resolve({
        ...searchResult([MOCK_CHANGES[0]]),
      });
      await requests[0].request.promise;
    });
    assert.match(mounted.container.textContent, /数据已同步/);
    assert.match(mounted.container.textContent, /1 条记录/);

    const project = mounted.container.querySelector("select");
    assert.ok(project);
    await act(async () => {
      project.value = "支付平台";
      project.dispatchEvent(new mounted.window.Event("change", { bubbles: true }));
    });
    assert.equal(requests.length, 2);

    await act(async () => {
      requests[1].request.reject(new Error("source unavailable"));
      await requests[1].request.promise.catch(() => {});
    });

    assert.match(mounted.container.textContent, /同步失败/);
    assert.doesNotMatch(mounted.container.textContent, /数据已同步/);
    assert.doesNotMatch(mounted.container.textContent, /1 条记录/);
    const filterResultLive = mounted.container.querySelector(
      '.change-filter__footer > p[aria-live="polite"]',
    );
    assert.ok(filterResultLive);
    assert.equal(filterResultLive.textContent, "查询失败");
    assert.doesNotMatch(filterResultLive.textContent, /查询中/);
  } finally {
    await mounted.unmount();
  }
});

test("filter result live region announces a pending query instead of zero results", async () => {
  const request = deferred();
  const mounted = await mount(
    createElement(ChangeManagementPage, {
      adapter: { search: () => request.promise },
    }),
  );

  try {
    const liveResult = mounted.container.querySelector(
      '.change-filter__footer > p[aria-live="polite"]',
    );
    assert.ok(liveResult);
    assert.equal(liveResult.textContent, "查询中");
    assert.doesNotMatch(mounted.container.textContent, /找到 0 条变更/);
  } finally {
    await mounted.unmount();
  }
});

test("ignores an older response that settles after the current query", async () => {
  const requests = [];
  const adapter = {
    search(query) {
      const request = deferred();
      requests.push({ query, request });
      return request.promise;
    },
  };
  const mounted = await mount(createElement(ChangeManagementPage, { adapter }));

  try {
    const project = mounted.container.querySelector("select");
    assert.ok(project);
    await act(async () => {
      project.value = "支付平台";
      project.dispatchEvent(new mounted.window.Event("change", { bubbles: true }));
    });
    assert.equal(requests.length, 2);

    await act(async () => {
      requests[1].request.resolve(searchResult([MOCK_CHANGES[0]]));
      await requests[1].request.promise;
    });
    assert.match(mounted.container.textContent, new RegExp(MOCK_CHANGES[0].title));

    await act(async () => {
      requests[0].request.resolve(searchResult([MOCK_CHANGES[2]]));
      await requests[0].request.promise;
    });
    assert.match(mounted.container.textContent, new RegExp(MOCK_CHANGES[0].title));
    assert.doesNotMatch(mounted.container.textContent, new RegExp(MOCK_CHANGES[2].title));
  } finally {
    await mounted.unmount();
  }
});

test("resetting filters while requests are pending keeps stale results hidden", async () => {
  const requests = [];
  const adapter = {
    search(query) {
      const request = deferred();
      requests.push({ query, request });
      return request.promise;
    },
  };
  const mounted = await mount(createElement(ChangeManagementPage, { adapter }));

  try {
    await act(async () => {
      requests[0].request.resolve(searchResult([MOCK_CHANGES[0]]));
      await requests[0].request.promise;
    });
    assert.match(mounted.container.textContent, new RegExp(MOCK_CHANGES[0].title));

    const project = mounted.container.querySelector("select");
    assert.ok(project);
    await act(async () => {
      project.value = "支付平台";
      project.dispatchEvent(new mounted.window.Event("change", { bubbles: true }));
    });
    assert.equal(requests.length, 2);

    const reset = Array.from(mounted.container.querySelectorAll("button")).find(
      (button) => button.textContent === "一键清空",
    );
    assert.ok(reset);
    await act(async () => {
      reset.click();
    });

    assert.equal(requests.length, 3);
    assert.match(mounted.container.textContent, /正在查询变更记录/);
    assert.doesNotMatch(mounted.container.textContent, /数据已同步/);
    assert.doesNotMatch(mounted.container.textContent, new RegExp(MOCK_CHANGES[0].title));
  } finally {
    await mounted.unmount();
  }
});

test("changing adapters keeps the previous adapter result hidden until the new search settles", async () => {
  const firstRequest = deferred();
  const secondRequest = deferred();
  const firstAdapter = { search: () => firstRequest.promise };
  const secondAdapter = { search: () => secondRequest.promise };
  const mounted = await mount(createElement(ChangeManagementPage, { adapter: firstAdapter }));

  try {
    await act(async () => {
      firstRequest.resolve(searchResult([MOCK_CHANGES[0]]));
      await firstRequest.promise;
    });
    assert.match(mounted.container.textContent, new RegExp(MOCK_CHANGES[0].title));

    await mounted.render(createElement(ChangeManagementPage, { adapter: secondAdapter }));

    assert.match(mounted.container.textContent, /正在查询变更记录/);
    assert.doesNotMatch(mounted.container.textContent, /数据已同步/);
    assert.doesNotMatch(mounted.container.textContent, new RegExp(MOCK_CHANGES[0].title));
  } finally {
    await mounted.unmount();
  }
});

test("renders empty, partial-source, failure, and retry states from injected adapters", async () => {
  const empty = await mount(
    createElement(ChangeManagementPage, {
      adapter: { search: async () => searchResult([]) },
    }),
  );
  try {
    assert.match(empty.container.textContent, /没有匹配的变更记录/);
  } finally {
    await empty.unmount();
  }

  const partial = await mount(
    createElement(ChangeManagementPage, {
      adapter: {
        search: async () => searchResult([MOCK_CHANGES[0]], { config: "unavailable" }),
      },
    }),
  );
  try {
    assert.match(partial.container.textContent, /部分数据源暂不可用/);
    assert.match(partial.container.textContent, /配置变更暂未返回/);
  } finally {
    await partial.unmount();
  }

  let calls = 0;
  const retrying = await mount(
    createElement(ChangeManagementPage, {
      adapter: {
        async search() {
          calls += 1;
          if (calls === 1) {
            throw new Error("offline");
          }
          return searchResult([MOCK_CHANGES[0]]);
        },
      },
    }),
  );
  try {
    assert.match(retrying.container.textContent, /暂时无法查询变更/);
    assert.doesNotMatch(retrying.container.textContent, /数据已同步/);
    const retryButton = Array.from(retrying.container.querySelectorAll("button")).find(
      (button) => button.textContent === "重新加载",
    );
    assert.ok(retryButton);
    await act(async () => {
      retryButton.click();
    });
    assert.equal(calls, 2);
    assert.match(retrying.container.textContent, new RegExp(MOCK_CHANGES[0].title));
  } finally {
    await retrying.unmount();
  }
});

test("drawer renders every source plugin and keeps keyboard focus contained", async () => {
  const variants = [
    [MOCK_CHANGES.find((record) => record.sourceType === "release"), ["变更前版本", "目标版本", "构建号", "提交摘要", "部署策略", "实例完成度", "持续时间"]],
    [MOCK_CHANGES.find((record) => record.sourceType === "config"), ["配置键", "命名空间", "变更前值", "变更后值", "作用范围", "热更新"]],
    [MOCK_CHANGES.find((record) => record.sourceType === "database"), ["数据库", "Schema", "对象", "SQL 类型", "SQL 摘要", "执行时长", "影响行数", "审核单号"]],
  ];

  for (const [record, labels] of variants) {
    assert.ok(record);
    const mounted = await mount(createElement(DrawerHarness, { record }));
    try {
      for (const label of labels) {
        assert.match(mounted.container.textContent, new RegExp(label));
      }
    } finally {
      await mounted.unmount();
    }
  }

  let closeCalls = 0;
  const mounted = await mount(
    createElement(DrawerHarness, {
      record: MOCK_CHANGES[0],
      onClose: () => {
        closeCalls += 1;
      },
    }),
  );
  try {
    const trigger = Array.from(mounted.container.querySelectorAll("button")).find(
      (button) => button.textContent === "打开详情",
    );
    const close = mounted.container.querySelector('[aria-label="关闭变更详情"]');
    const copy = Array.from(mounted.container.querySelectorAll("button")).find(
      (button) => button.textContent === "复制编号",
    );
    assert.ok(trigger);
    assert.ok(close);
    assert.ok(copy);
    assert.equal(mounted.window.document.activeElement, close);
    assert.equal(mounted.window.document.body.style.overflow, "hidden");
    assert.equal(mounted.container.querySelector(".sidebar").inert, true);
    assert.equal(mounted.container.querySelector("#change-main").inert, true);

    copy.focus();
    copy.dispatchEvent(
      new mounted.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
    assert.equal(mounted.window.document.activeElement, close);

    close.focus();
    close.dispatchEvent(
      new mounted.window.KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    assert.equal(mounted.window.document.activeElement, copy);

    await act(async () => {
      mounted.window.document.dispatchEvent(
        new mounted.window.KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    assert.equal(closeCalls, 1);
    assert.equal(mounted.container.querySelector('[role="dialog"]'), null);
    assert.equal(mounted.window.document.body.style.overflow, "");
    assert.equal(mounted.container.querySelector(".sidebar").inert, false);
    assert.equal(mounted.container.querySelector("#change-main").inert, false);
    assert.equal(mounted.window.document.activeElement, trigger);
  } finally {
    await mounted.unmount();
  }
});

test("drawer preserves common fields and safely falls back for a runtime unknown source", async () => {
  const unknownSourceRecord = {
    ...MOCK_CHANGES[0],
    id: "CHG-RUNTIME-UNKNOWN",
    sourceType: "workflow",
    sourceName: "Internal Workflow",
    title: "未知来源运行时记录",
    details: { stage: "approval" },
  };
  const mounted = await mount(createElement(DrawerHarness, { record: unknownSourceRecord }));

  try {
    assert.match(mounted.container.textContent, /未知来源运行时记录/);
    assert.match(mounted.container.textContent, /CHG-RUNTIME-UNKNOWN/);
    assert.match(mounted.container.textContent, /Internal Workflow/);
    assert.match(mounted.container.textContent, /类型：未知来源/);
    assert.match(mounted.container.textContent, /暂不支持该来源详情/);
  } finally {
    await mounted.unmount();
  }
});

test("a changed time range is removable from the active filter list", async () => {
  const mounted = await mount(
    createElement(ChangeManagementPage, {
      adapter: { search: async () => searchResult([]) },
    }),
  );

  try {
    const range = mounted.container.querySelectorAll("select")[1];
    assert.ok(range);
    await act(async () => {
      range.value = "24h";
      range.dispatchEvent(new mounted.window.Event("change", { bubbles: true }));
    });

    const rangeChip = Array.from(mounted.container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("时间：最近 24 小时"),
    );
    assert.ok(rangeChip);

    await act(async () => {
      rangeChip.click();
    });
    assert.equal(range.value, "7d");
  } finally {
    await mounted.unmount();
  }
});

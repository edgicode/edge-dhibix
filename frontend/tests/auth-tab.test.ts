import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { NextRequest } from "next/server";
import { middleware } from "../middleware";
import { parseIndex, stripSlotPrefix, tabPath } from "../lib/tab-path";
import {
  clearTabSession,
  fetchBrowserAccounts,
  getTabContextToken,
  getTabUserId,
  selectBrowserAccount,
  setTabSession,
  validateTabContext,
} from "../lib/session";
import { ApiError, api, fetchDhibixMe } from "../lib/api";

describe("Dhibix per-tab routing and middleware", () => {
  it("parses slot indices and prefixes/strips tab paths", () => {
    expect(parseIndex("0")).toBe(0);
    expect(parseIndex("12")).toBe(12);
    expect(parseIndex("abc")).toBeNull();
    expect(parseIndex("100")).toBeNull();
    expect(tabPath("/", 2)).toBe("/u/2");
    expect(tabPath("/servers", 2)).toBe("/u/2/servers");
    expect(tabPath("alerts", 1)).toBe("/u/1/alerts");
    expect(tabPath("/u/3/servers", 1)).toBe("/u/3/servers");
    expect(stripSlotPrefix("/u/1/servers/abc/overview")).toBe("/servers/abc/overview");
    expect(stripSlotPrefix("/u/0")).toBe("/");
  });

  it("redirects unprefixed routes to /u/0/... and preserves /u/:index/...", () => {
    const rootRes = middleware(new NextRequest("https://dhibix.edgicode.com/"));
    expect(rootRes.status).toBe(307);
    expect(rootRes.headers.get("location")).toBe("https://dhibix.edgicode.com/u/0");
    expect(rootRes.headers.get("cache-control")).toBe("private, no-store");

    const serversRes = middleware(new NextRequest("https://dhibix.edgicode.com/servers?q=prod"));
    expect(serversRes.status).toBe(307);
    expect(serversRes.headers.get("location")).toBe("https://dhibix.edgicode.com/u/0/servers?q=prod");

    const slotRes = middleware(new NextRequest("https://dhibix.edgicode.com/u/1/dashboard"));
    expect(slotRes.status).toBe(200);
    expect(slotRes.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("Dhibix tab sessionStorage, Central auth helpers, and API client", () => {
  const store = new Map<string, string>();
  const origWindow = globalThis.window;
  const origSessionStorage = globalThis.sessionStorage;
  const origFetch = globalThis.fetch;
  const origEvent = globalThis.Event;
  let dispatched: string[] = [];

  beforeEach(() => {
    store.clear();
    dispatched = [];
    (globalThis as unknown as { window: unknown }).window = {
      dispatchEvent: (ev: { type: string }) => {
        dispatched.push(ev.type);
        return true;
      },
    };
    (globalThis as unknown as { Event: unknown }).Event = class {
      constructor(public type: string) {}
    };
    (globalThis as unknown as { sessionStorage: unknown }).sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
  });

  afterEach(() => {
    (globalThis as unknown as { window: unknown }).window = origWindow;
    (globalThis as unknown as { sessionStorage: unknown }).sessionStorage = origSessionStorage;
    (globalThis as unknown as { fetch: unknown }).fetch = origFetch;
    (globalThis as unknown as { Event: unknown }).Event = origEvent;
  });

  it("stores and clears context token and user id in sessionStorage only", () => {
    expect(getTabContextToken()).toBeNull();
    expect(getTabUserId()).toBeNull();
    setTabSession("ctx_tok_1", "usr_1");
    expect(getTabContextToken()).toBe("ctx_tok_1");
    expect(getTabUserId()).toBe("usr_1");
    clearTabSession();
    expect(getTabContextToken()).toBeNull();
    expect(getTabUserId()).toBeNull();
  });

  it("selects account with edgicode-dhibix application_id and credentials include", async () => {
    const fetchMock = mock(async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: { context_token: "ctx_dhibix", user_id: "usr_2", slot_index: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;

    const res = await selectBrowserAccount("usr_2");
    expect(res.context_token).toBe("ctx_dhibix");
    expect(getTabContextToken()).toBe("ctx_dhibix");
    expect(getTabUserId()).toBe("usr_2");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://server.edgicode.com/api/v1/auth/accounts/select");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(String(init.body))).toEqual({
      account_id: "usr_2",
      application_id: "edgicode-dhibix",
      label: "dhibix-tab",
    });
  });

  it("returns empty array on 401 from fetchBrowserAccounts and validates tab context", async () => {
    let call = 0;
    const fetchMock = mock(async () => {
      call++;
      if (call === 1) return new Response(null, { status: 401 });
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;

    expect(await fetchBrowserAccounts()).toEqual([]);
    setTabSession("ctx_live", "usr_1");
    expect(await validateTabContext()).toBe(true);
    const [, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(init.credentials).toBe("include");
    expect((init.headers as Record<string, string>)["X-Account-Context"]).toBe("ctx_live");
  });

  it("sends X-Account-Context to dhibix-api and dispatches edgicode:auth-expired on 401", async () => {
    setTabSession("ctx_api", "usr_api");
    let call = 0;
    const fetchMock = mock(async () => {
      call++;
      if (call === 1) {
        return new Response(
          JSON.stringify({
            user: {
              id: "u_1",
              central_user_id: "usr_api",
              username: "admin",
              email: "admin@edgicode.com",
              given_name: "Dhibix",
              surname: "Admin",
              role: "admin",
              active: true,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: "authentication required" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;

    const me = await fetchDhibixMe();
    expect(me.email).toBe("admin@edgicode.com");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://dhibix-api.edgicode.com/api/v1/auth/me");
    expect(init.credentials).toBe("include");
    expect((init.headers as Record<string, string>)["X-Account-Context"]).toBe("ctx_api");

    await expect(api("/servers")).rejects.toBeInstanceOf(ApiError);
    expect(dispatched).toEqual(["edgicode:auth-expired"]);
  });
});

import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { NextRequest } from "next/server";
import { middleware } from "../middleware";
import { parseIndex, stripSlotPrefix, tabPath } from "../lib/tab-path";
import {
  clearOAuthSession,
  getAccessToken,
  refreshOAuthSession,
  setAccessToken,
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

describe("Dhibix OAuth 2.0 in-memory token and API client", () => {
  const origWindow = globalThis.window;
  const origFetch = globalThis.fetch;
  const origEvent = globalThis.Event;
  let dispatched: string[] = [];

  beforeEach(() => {
    clearOAuthSession();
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
  });

  afterEach(() => {
    clearOAuthSession();
    (globalThis as unknown as { window: unknown }).window = origWindow;
    (globalThis as unknown as { fetch: unknown }).fetch = origFetch;
    (globalThis as unknown as { Event: unknown }).Event = origEvent;
  });

  it("keeps OAuth access token strictly in memory", () => {
    expect(getAccessToken()).toBeNull();
    setAccessToken("oauth_at_1");
    expect(getAccessToken()).toBe("oauth_at_1");
    clearOAuthSession();
    expect(getAccessToken()).toBeNull();
  });

  it("sends Authorization Bearer without X-Account-Context and refreshes on 401", async () => {
    setAccessToken("oauth_expired");
    let call = 0;
    const fetchMock = mock(async (url: string) => {
      call++;
      if (url.endsWith("/api/v1/auth/refresh")) {
        return new Response(
          JSON.stringify({
            accessToken: "oauth_fresh",
            user: {
              id: "u_1",
              central_user_id: "usr_oauth",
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
      if (call === 1) {
        return new Response(JSON.stringify({ error: "authentication required" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          user: {
            id: "u_1",
            central_user_id: "usr_oauth",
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
    });
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;

    const me = await fetchDhibixMe();
    expect(me.email).toBe("admin@edgicode.com");
    expect(getAccessToken()).toBe("oauth_fresh");

    const [firstUrl, firstInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(firstUrl).toBe("https://dhibix-api.edgicode.com/api/v1/auth/me");
    expect(firstInit.credentials).toBe("include");
    const firstHeaders = firstInit.headers as Record<string, string>;
    expect(firstHeaders["Authorization"]).toBe("Bearer oauth_expired");
    expect(firstHeaders["X-Account-Context"]).toBeUndefined();

    const [, retryInit] = fetchMock.mock.calls[2] as unknown as [string, RequestInit];
    expect((retryInit.headers as Record<string, string>)["Authorization"]).toBe("Bearer oauth_fresh");
    expect(dispatched).toEqual([]);
  });

  it("dispatches edgicode:auth-expired when refresh fails on 401", async () => {
    const fetchMock = mock(async () =>
      new Response(JSON.stringify({ error: "authentication required" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;

    await expect(api("/servers")).rejects.toBeInstanceOf(ApiError);
    expect(dispatched).toEqual(["edgicode:auth-expired"]);
    expect(await refreshOAuthSession()).toBeNull();
  });
});

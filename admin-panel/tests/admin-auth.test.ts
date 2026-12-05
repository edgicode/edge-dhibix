import { afterEach, describe, expect, mock, test } from "bun:test";
import { currentAdmin, loginURL, logoutAdmin, parsePrincipal } from "../lib/admin-auth";
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const principal = { admin_id: "a-1", username: "central-admin", role: "auditor" };
function response(status: number, body: unknown) {
 const fn = mock(async () => new Response(JSON.stringify(body), { status }));
 globalThis.fetch = fn as unknown as typeof fetch;
 return fn;
}
describe("central administration", () => {
 test("login preserves the complete current URL", () => {
  const next = "https://admin-dhibix.edgicode.com/audit?filter=high&tab=2#detail";
  const url = new URL(loginURL(next));
  expect(url.origin).toBe("https://company-admin.edgicode.com");
  expect(url.pathname).toBe("/login");
  expect(url.searchParams.get("next")).toBe(next);
 });
 test("principal accepts only central roles", () => {
  for (const role of ["super_admin", "admin", "auditor"]) expect(parsePrincipal({ ...principal, role }).role).toBe(role);
  expect(() => parsePrincipal({ ...principal, role: "viewer" })).toThrow();
  expect(() => parsePrincipal({ ...principal, admin_id: "" })).toThrow();
 });
 test("session request includes cookies and does not cache", async () => {
  const fn = response(200, principal);
  expect(await currentAdmin()).toEqual(principal);
  const call = fn.mock.calls[0] as unknown as [string, RequestInit] | undefined;
  expect(call?.[0]).toBe("https://dhibix-api.edgicode.com/api/v1/admin/auth/me");
  expect(call?.[1].credentials).toBe("include");
  expect(call?.[1].cache).toBe("no-store");
 });
 test("missing session signals 401", async () => {
  response(401, {}); await expect(currentAdmin()).rejects.toMatchObject({ status: 401 });
 });
 test("forbidden session is not treated as signed out", async () => {
  response(403, {}); await expect(currentAdmin()).rejects.toMatchObject({ status: 403 });
 });
 test("logout posts to the real central endpoint with cookies", async () => {
  const fn = response(200, { success: true, data: { logged_out: true } });
  await logoutAdmin();
  const call = fn.mock.calls[0] as unknown as [string, RequestInit] | undefined;
  expect(call?.[0]).toBe("https://server.edgicode.com/api/v1/admin/auth/logout");
  expect(call?.[1].method).toBe("POST");
  expect(call?.[1].credentials).toBe("include");
 });
 test("logout failure is not reported as success", async () => {
  response(500, {}); await expect(logoutAdmin()).rejects.toThrow();
 });
 test("already revoked logout is safe", async () => {
  response(401, {}); await expect(logoutAdmin()).resolves.toBeUndefined();
 });
});

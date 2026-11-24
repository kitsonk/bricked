import { expect, test } from "vitest";
import { _resetAuthConfigForTesting } from "@/utils/auth.ts";
import { loginPost } from "@/routes/login.ts";
import type { APIContext } from "astro";

function setEnv() {
  process.env.APP_USERNAME = "admin";
  process.env.APP_PASSWORD = "s3cret-passw0rd";
  process.env.SESSION_SECRET = "test-session-secret-do-not-use-in-prod";
  _resetAuthConfigForTesting();
}

function context(username: string, password: string): APIContext {
  const request = new Request("http://localhost/login", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ username, password, from: "/orders" }),
  });
  return { request, url: new URL("http://localhost/login") } as unknown as APIContext;
}

test("loginPost: wrong password returns status 401 so the banlist counts it", async () => {
  setEnv();
  const result = await loginPost(context("admin", "wrong"));
  expect(result.kind).toEqual("data");
  if (result.kind !== "data") return;
  expect(result.status).toEqual(401);
  expect(result.data.error).toEqual("Invalid username or password.");
});

test("loginPost: correct password redirects without a 401", async () => {
  setEnv();
  const result = await loginPost(context("admin", "s3cret-passw0rd"));
  expect(result.kind).toEqual("response");
});

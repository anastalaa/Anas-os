import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "./client";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("api client", () => {
  it("fails clearly when the API URL is not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_OPERAVIA_API_URL", "");
    await expect(apiFetch("/me")).rejects.toBeInstanceOf(ApiError);
  });

  it("sends JSON and surfaces server error messages", async () => {
    vi.stubEnv("NEXT_PUBLIC_OPERAVIA_API_URL", "https://api.example.test/");
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(JSON.stringify({ error: "Invalid email or password." }), { status: 401 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("window", {
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    });
    await expect(
      apiFetch("/auth/login", { method: "POST", body: { email: "a@b.ma" } }),
    ).rejects.toThrow("Invalid email or password.");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.example.test/api/auth/login");
  });
});

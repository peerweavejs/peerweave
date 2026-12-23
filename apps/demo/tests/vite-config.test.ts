import { afterEach, expect, it, vi } from "vitest";

const allowedHosts = async (value?: string) => {
  vi.resetModules();
  vi.stubEnv("PEERWEAVE_ALLOWED_HOSTS", value);
  return (await import("../vite.config.js")).default.server?.allowedHosts;
};
afterEach(() => {
  vi.unstubAllEnvs();
});

it("allows no additional hostnames unless the developer configures them", async () => {
  expect(await allowedHosts()).toEqual([]);
  expect(await allowedHosts(" , ")).toEqual([]);
  expect(await allowedHosts("demo.example.com, other.example.com")).toEqual([
    "demo.example.com",
    "other.example.com",
  ]);
});

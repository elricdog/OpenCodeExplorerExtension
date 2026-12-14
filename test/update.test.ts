import { describe, expect, it } from "vitest"
import { compareVersions } from "../src/update.js"

describe("compareVersions", () => {
  it("orders semantic versions", () => {
    expect(compareVersions("1.3.1", "1.3.0")).toBeGreaterThan(0)
    expect(compareVersions("1.3.0", "1.3.1")).toBeLessThan(0)
    expect(compareVersions("1.3.1", "1.3.1")).toBe(0)
    expect(compareVersions("v1.4.0", "1.3.9")).toBeGreaterThan(0)
    expect(compareVersions("2.0.0", "1.99.99")).toBeGreaterThan(0)
  })
})
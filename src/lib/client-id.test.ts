import { afterEach, describe, expect, it, vi } from "vitest";
import { clientId } from "./client-id";

describe("clientId", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("works where randomUUID is missing (http on the office network) and gives different version 4 ids", () => {
    const real = globalThis.crypto;
    vi.stubGlobal("crypto", { getRandomValues: real.getRandomValues.bind(real) });
    const ids = new Set(Array.from({ length: 200 }, clientId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

import { describe, expect, it } from "vitest";
import { createProGate, type PaywallOutcome, paywallOnProRequired } from "./pro-gate";

function gate({ isPro = false, outcome = "cancelled" as PaywallOutcome } = {}) {
  const shown: string[] = [];
  let refreshes = 0;
  const proGate = createProGate({
    isPro: () => isPro,
    presentPaywall: async (feature) => {
      shown.push(feature);
      return outcome;
    },
    refresh: async () => {
      refreshes += 1;
    },
  });
  return {
    ...proGate,
    shown,
    get refreshes() {
      return refreshes;
    },
  };
}

describe("requirePro", () => {
  it("lets a Pro User through without a paywall", async () => {
    const g = gate({ isPro: true });

    expect(await g.requirePro("ai-import")).toBe(true);
    expect(g.shown).toEqual([]);
  });

  it("shows the paywall to a User without Pro and stays closed when they cancel", async () => {
    const g = gate({ outcome: "cancelled" });

    expect(await g.requirePro("nutritionist")).toBe(false);
    expect(g.shown).toEqual(["nutritionist"]);
    expect(g.refreshes).toBe(0);
  });

  it.each(["purchased", "restored", "already-pro"] as const)(
    "opens the feature and refreshes Pro when the paywall ends %s",
    async (outcome) => {
      const g = gate({ outcome });

      expect(await g.requirePro("ai-import")).toBe(true);
      expect(g.refreshes).toBe(1);
    },
  );

  it("stays closed when purchases are unavailable or fail", async () => {
    expect(await gate({ outcome: "unavailable" }).requirePro("ai-import")).toBe(false);
    expect(await gate({ outcome: "error" }).requirePro("ai-import")).toBe(false);
  });

  it("opens one paywall when several features ask at once", async () => {
    const g = gate({ outcome: "purchased" });

    const results = await Promise.all([g.requirePro("ai-import"), g.requirePro("nutritionist")]);

    expect(results).toEqual([true, true]);
    expect(g.shown).toEqual(["ai-import"]);
  });

  it("still opens the paywall when refreshing Pro fails", async () => {
    const proGate = createProGate({
      isPro: () => false,
      presentPaywall: async () => "purchased",
      refresh: async () => {
        throw new Error("offline");
      },
    });

    expect(await proGate.requirePro("ai-import")).toBe(true);
  });
});

describe("paywallOnProRequired", () => {
  const proRequired = (feature: string) =>
    new Response(JSON.stringify({ error: "pro_required", feature }), { status: 403 });

  function server(responses: Response[]) {
    const calls: (RequestInit | undefined)[] = [];
    const fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init);
      const next = responses.shift();
      if (!next) throw new Error("no more responses");
      return next;
    };
    return { fetch, calls };
  }

  it("passes other responses through untouched", async () => {
    const s = server([new Response("{}", { status: 403 })]);
    const unlocked: string[] = [];
    const fetch = paywallOnProRequired(s.fetch, async (f) => {
      unlocked.push(f);
      return true;
    });

    expect((await fetch("/x")).status).toBe(403);
    expect(unlocked).toEqual([]);
  });

  it("shows the paywall on pro_required and retries the call once Pro is bought", async () => {
    const s = server([proRequired("ai-import"), new Response("{}", { status: 200 })]);
    const unlocked: string[] = [];
    const fetch = paywallOnProRequired(s.fetch, async (f) => {
      unlocked.push(f);
      return true;
    });

    const res = await fetch("/ai-import", { method: "POST", body: "{}" });

    expect(res.status).toBe(200);
    expect(unlocked).toEqual(["ai-import"]);
    expect(s.calls).toHaveLength(2);
    expect(s.calls[1]?.body).toBe("{}");
  });

  it("returns the 403 when the User closes the paywall", async () => {
    const s = server([proRequired("nutritionist")]);
    const fetch = paywallOnProRequired(s.fetch, async () => false);

    const res = await fetch("/nutritionist");

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "pro_required", feature: "nutritionist" });
    expect(s.calls).toHaveLength(1);
  });

  it("retries only once even if the API still says pro_required", async () => {
    const s = server([proRequired("ai-import"), proRequired("ai-import")]);
    let paywalls = 0;
    const fetch = paywallOnProRequired(s.fetch, async () => {
      paywalls += 1;
      return true;
    });

    expect((await fetch("/ai-import")).status).toBe(403);
    expect(paywalls).toBe(1);
  });
});

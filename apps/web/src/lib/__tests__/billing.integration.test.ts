import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  users,
  memberships,
  organizations,
  organizationBilling,
  planFor,
} from "@agency-saas/db";
import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db } from "../database";
import { openBilling, refreshCustomer, stripeClient } from "../billing";
import { billingConfig, acceptsSubscriptions } from "../billing-config";
import { POST } from "../../app/api/stripe/webhook/route";

function local() {
  vi.stubEnv("WEBPROBE_HOSTED_PLANS", "1");
  vi.stubEnv("WEBPROBE_STRIPE_LIVE", "0");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_" + randomUUID());
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_" + randomUUID());
  vi.stubEnv("STRIPE_PRO_PRICE_ID", "price_test");
  return billingConfig()!;
}
afterEach(() => vi.unstubAllEnvs());
describe("Stripe checks", () => {
  it("requires explicit activation, isolates local test mode and rejects incomplete settings", () => {
    expect(local().live).toBe(false);
    vi.stubEnv("BETTER_AUTH_URL", "https://webprobe.fr");
    expect(billingConfig()).toBeNull();
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_" + randomUUID());
    expect(billingConfig()).toBeNull();
    vi.stubEnv("WEBPROBE_STRIPE_LIVE", "1");
    expect(billingConfig()?.live).toBe(true);
    vi.stubEnv("WEBPROBE_RUNTIME_ENV", "preproduction");
    vi.stubEnv("WEBPROBE_INTERNAL_DEEP_WORKER", "enabled");
    expect(acceptsSubscriptions(billingConfig())).toBe(false);
    vi.stubEnv("WEBPROBE_RUNTIME_ENV", "production");
    expect(acceptsSubscriptions(billingConfig())).toBe(true);
    vi.stubEnv("WEBPROBE_INTERNAL_DEEP_WORKER", "disabled");
    expect(acceptsSubscriptions(billingConfig())).toBe(false);
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    expect(billingConfig()).toBeNull();
  });
  it("authenticates the original bytes and rejects mode mismatch before reconciliation", async () => {
    const config = local();
    const stripe = stripeClient(config);
    const request = (body: string, header: string) =>
      POST(
        new Request(config.returnUrl, {
          method: "POST",
          body,
          headers: { "stripe-signature": header },
        }),
      );
    const sign = (payload: string) =>
      stripe.webhooks.generateTestHeaderString({
        payload,
        secret: config.webhook,
      });
    const sample = JSON.stringify({
      type: "customer.created",
      livemode: false,
      data: { object: {} },
    });
    expect((await request(sample, "")).status).toBe(400);
    expect((await request(sample + " ", sign(sample))).status).toBe(400);
    const wrong = sample.replace("false", "true");
    expect((await request(wrong, sign(wrong))).status).toBe(400);
    expect((await request(sample, sign(sample))).status).toBe(204);
    vi.stubEnv("WEBPROBE_HOSTED_PLANS", "0");
    expect((await request(sample, sign(sample))).status).toBe(503);
  });
});
const suite = process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;
suite("Hosted billing", () => {
  it("serializes checkout, gates owners and grants only confirmed entitlements", async () => {
    const config = local();
    const id = randomUUID(),
      org = randomUUID(),
      email = id + "@example.invalid";
    const price = {
      id: config.price,
      active: true,
      livemode: false,
      currency: "eur",
      unit_amount: 3000,
      tax_behavior: "inclusive",
      recurring: {
        interval: "month",
        interval_count: 1,
        usage_type: "licensed",
      },
    };
    const customer = "cus_" + id;
    const current = {
      id: "sub_" + id,
      customer,
      livemode: false,
      status: "active",
      metadata: { organizationId: org },
      items: {
        data: [
          {
            price,
            quantity: 1,
            current_period_end: Math.floor(Date.now() / 1000) + 3600,
          },
        ],
      },
      latest_invoice: { status: "paid" },
    };
    const checkout = {
      id: "cs_" + id,
      customer,
      status: "open",
      url: "https://checkout.example/",
      line_items: { data: [{ price }] },
      livemode: false,
    };
    const result: { data: (typeof current)[] } = { data: [] };
    const provider = {
      customers: { create: vi.fn(async () => ({ id: customer })) },
      prices: { retrieve: vi.fn(async () => price) },
      subscriptions: { list: vi.fn(async () => result) },
      checkout: {
        sessions: {
          create: vi.fn(async () => checkout),
          retrieve: vi.fn(async () => checkout),
        },
      },
      billingPortal: {
        sessions: {
          create: vi.fn(async () => ({ url: "https://portal.example/" })),
        },
      },
    };
    const stripe = provider as unknown as Stripe;
    const open = () => openBilling({ id, email }, org, config, stripe);
    const refresh = () => refreshCustomer(customer, config, stripe);
    try {
      await db.insert(users).values({ id, email, displayName: "Pilot" });
      await db.insert(organizations).values({ id: org, name: "Pilot" });
      await db
        .insert(memberships)
        .values({ userId: id, organizationId: org, role: "admin" });
      await expect(open()).rejects.toThrow("access denied");
      expect(provider.customers.create).not.toHaveBeenCalled();
      await db
        .update(memberships)
        .set({ role: "owner" })
        .where(eq(memberships.organizationId, org));
      price.unit_amount = 1900;
      await expect(open()).rejects.toThrow("configuration mismatch");
      expect(provider.checkout.sessions.create).not.toHaveBeenCalled();
      price.unit_amount = 3000;
      price.tax_behavior = "exclusive";
      await expect(open()).rejects.toThrow("configuration mismatch");
      expect(provider.checkout.sessions.create).not.toHaveBeenCalled();
      price.tax_behavior = "inclusive";
      expect(await Promise.all([open(), open()])).toEqual([
        checkout.url,
        checkout.url,
      ]);
      expect(provider.checkout.sessions.create).toHaveBeenCalledTimes(1);
      expect(await planFor(db, org)).toBe("free");
      result.data = [current];
      await Promise.all([refresh(), refresh()]);
      expect(await planFor(db, org)).toBe("pro");
      expect(await open()).toBe("https://portal.example/");
      expect(provider.checkout.sessions.create).toHaveBeenCalledTimes(1);
      current.latest_invoice.status = "open";
      await refresh();
      expect(await planFor(db, org)).toBe("free");
      current.latest_invoice.status = "paid";
      current.items.data[0].quantity = 2;
      await refresh();
      expect(await planFor(db, org)).toBe("free");
      current.items.data[0].quantity = 1;
      await refresh();
      expect(await planFor(db, org)).toBe("pro");
      result.data = [current, { ...current, id: "duplicate" }];
      await expect(refresh()).rejects.toThrow("review required");
      result.data = [current];
      current.status = "canceled";
      await refresh();
      await refresh();
      expect(await planFor(db, org)).toBe("free");
      const [saved] = await db
        .select()
        .from(organizationBilling)
        .where(eq(organizationBilling.organizationId, org));
      expect(saved.subscriptionId).toBeNull();
    } finally {
      await db.delete(organizations).where(eq(organizations.id, org));
      await db.delete(users).where(eq(users.id, id));
    }
  });
});

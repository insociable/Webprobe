import Stripe from "stripe";
import { and, eq, sql } from "drizzle-orm";
import {
  memberships,
  organizationBilling,
  proPriceCents,
  planFor,
} from "@agency-saas/db";
import { acceptsSubscriptions, type BillingConfig } from "./billing-config";
import { db } from "./database";
import { OrganizationAccessError } from "./organization-site-service";

type BillingTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Customer = typeof organizationBilling.$inferSelect;
export function stripeClient(config: BillingConfig) {
  return new Stripe(config.secret, { timeout: 5000, maxNetworkRetries: 0 });
}

function verifyPrice(price: Stripe.Price, config: BillingConfig) {
  return (
    price.id === config.price &&
    price.livemode === config.live &&
    price.currency === "eur" &&
    price.unit_amount === proPriceCents &&
    price.tax_behavior === "inclusive" &&
    price.recurring?.interval === "month" &&
    price.recurring.interval_count === 1 &&
    price.recurring.usage_type === "licensed"
  );
}

async function currentSubscription(
  stripe: Stripe,
  record: Customer,
  config: BillingConfig,
) {
  const result = await stripe.subscriptions.list({
    customer: record.customerId,
    status: "all",
    price: config.price,
    limit: 10,
    expand: ["data.latest_invoice"],
  });
  const matches = result.data.filter(
    (sub) =>
      sub.status !== "canceled" &&
      sub.status !== "incomplete_expired" &&
      sub.livemode === config.live &&
      sub.metadata.organizationId === record.organizationId &&
      sub.customer === record.customerId,
  );
  // Never guess which subscription to bill if an operator has created duplicates.
  if (
    matches.length > 1 ||
    result.has_more ||
    result.data.some(
      (sub) =>
        sub.status !== "canceled" &&
        sub.status !== "incomplete_expired" &&
        !matches.includes(sub),
    )
  )
    throw new Error("Subscription review required");
  return matches[0];
}

// Re-read Stripe under the same row lock as checkout. Replayed and out-of-order
// events are hints to refresh, never a source of entitlement dates.
async function reconcile(
  tx: BillingTx,
  record: Customer,
  config: BillingConfig,
  stripe: Stripe,
) {
  const sub = await currentSubscription(stripe, record, config);
  const item = sub?.items.data[0],
    invoice = sub?.latest_invoice;
  const paid =
    sub?.status === "active" &&
    !sub.pause_collection &&
    invoice &&
    typeof invoice !== "string" &&
    invoice.status === "paid" &&
    sub.items.data.length === 1 &&
    !sub.items.has_more &&
    item?.quantity === 1 &&
    verifyPrice(item.price, config);
  const proUntil = paid ? new Date(item.current_period_end * 1000) : null;
  await tx
    .update(organizationBilling)
    .set({
      subscriptionId: sub?.id ?? null,
      proUntil,
      cancelAtPeriodEnd: sub?.cancel_at_period_end ?? false,
      ...(sub || record.subscriptionId ? { checkoutId: null } : {}),
      updatedAt: new Date(),
    })
    .where(eq(organizationBilling.organizationId, record.organizationId));
  return sub;
}

export async function refreshCustomer(
  customerId: string,
  config: BillingConfig,
  stripe = stripeClient(config),
) {
  await db.transaction(async (tx) => {
    const [record] = await tx
      .select()
      .from(organizationBilling)
      .where(eq(organizationBilling.customerId, customerId))
      .for("update");
    if (record) await reconcile(tx, record, config, stripe);
  });
}

export async function openBilling(
  user: { id: string; email: string },
  org: string,
  config: BillingConfig,
  stripe = stripeClient(config),
) {
  return db.transaction(async (tx) => {
    // Also serialize first-time checkout before a billing row exists.
    const [access] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, user.id),
          eq(memberships.organizationId, org),
          eq(memberships.role, "owner"),
        ),
      )
      .for("share");
    if (!access) throw new OrganizationAccessError();
    if ((await planFor(tx, org)) === "owner")
      throw new OrganizationAccessError(
        "Owner workspace does not require billing",
      );
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${"billing:" + org},0))`,
    );
    const [existing] = await tx
      .select()
      .from(organizationBilling)
      .where(eq(organizationBilling.organizationId, org))
      .for("update");
    let record = existing;
    if (!record) {
      if (!acceptsSubscriptions(config))
        throw new Error("Hosted features not configured");
      const customer = await stripe.customers.create(
        { email: user.email, metadata: { organizationId: org } },
        { idempotencyKey: "webprobe:customer:" + org },
      );
      [record] = await tx
        .insert(organizationBilling)
        .values({ organizationId: org, customerId: customer.id })
        .returning();
    }
    const sub = await reconcile(tx, record, config, stripe);
    if (sub) {
      const portal = await stripe.billingPortal.sessions.create({
        customer: record.customerId,
        return_url: config.returnUrl,
      });
      return portal.url;
    }
    if (!acceptsSubscriptions(config))
      throw new Error("Hosted features not configured");
    const price = await stripe.prices.retrieve(config.price);
    if (!price.active || !verifyPrice(price, config))
      throw new Error("Billing configuration mismatch");
    if (record.checkoutId) {
      const previous = await stripe.checkout.sessions.retrieve(
        record.checkoutId,
        { expand: ["line_items"] },
      );
      if (
        previous.customer !== record.customerId ||
        previous.livemode !== config.live
      )
        throw new Error("Invalid checkout");
      if (
        previous.status === "open" &&
        previous.url &&
        previous.line_items?.data[0]?.price?.id === config.price
      )
        return previous.url;
      if (previous.status !== "expired")
        throw new Error("Checkout pending review");
    }
    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        customer: record.customerId,
        client_reference_id: org,
        line_items: [{ price: config.price, quantity: 1 }],
        automatic_tax: { enabled: true },
        customer_update: { address: "auto", name: "auto" },
        billing_address_collection: "required",
        tax_id_collection: { enabled: true },
        subscription_data: { metadata: { organizationId: org } },
        success_url: config.returnUrl + "?etat=retour",
        cancel_url: config.returnUrl + "?etat=annule",
      },
      {
        idempotencyKey: [
          "webprobe",
          "checkout",
          org,
          config.price,
          record.checkoutId ??
            record.subscriptionId ??
            existing?.updatedAt.getTime() ??
            record.customerId,
        ].join(":"),
      },
    );
    if (!session.url) throw new Error("Missing checkout link");
    await tx
      .update(organizationBilling)
      .set({ checkoutId: session.id, updatedAt: new Date() })
      .where(eq(organizationBilling.organizationId, org));
    return session.url;
  });
}

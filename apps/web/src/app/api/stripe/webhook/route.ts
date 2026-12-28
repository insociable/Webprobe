import { billingConfig } from "../../../../lib/billing-config";
import { refreshCustomer, stripeClient } from "../../../../lib/billing";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const config = billingConfig();
  if (!config) return new Response(null, { status: 503 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response(null, { status: 400 });
  const stripe = stripeClient(config);
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      await request.text(),
      signature,
      config.webhook,
    );
  } catch {
    return new Response(null, { status: 400 });
  }
  if (event.livemode !== config.live)
    return new Response(null, { status: 400 });
  const relevant =
    event.type.startsWith("customer.subscription.") ||
    [
      "invoice.paid",
      "invoice.payment_failed",
      "invoice.voided",
      "checkout.session.completed",
    ].includes(event.type);
  const object = event.data.object;
  if (relevant && "customer" in object && object.customer) {
    const id =
      typeof object.customer === "string"
        ? object.customer
        : object.customer.id;
    try {
      await refreshCustomer(id, config, stripe);
    } catch {
      console.error("Stripe subscription refresh failed");
      return new Response(null, { status: 500 });
    }
  }
  return new Response(null, { status: 204 });
}

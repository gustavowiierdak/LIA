import "reflect-metadata";
import * as assert from "node:assert/strict";
import { NestFactory } from "@nestjs/core";
import Stripe = require("stripe");
import { AppModule } from "../apps/api/src/app.module";
import { BillingService } from "../apps/api/src/portal/billing.service";
import { PortalAuthService } from "../apps/api/src/portal/portal-auth.service";
import { PrismaService } from "../apps/api/src/prisma/prisma.service";
import { isolatedAssistantEnvironment } from "./assistant-test-environment";

async function main() {
  const cleanup = await isolatedAssistantEnvironment();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const auth = app.get(PortalAuthService), billing = app.get(BillingService), db = app.get(PrismaService);
    const account = await auth.register({ name: "Cliente QA", email: "stripe@example.invalid", password: "qa-only-password-123", timezone: "America/Sao_Paulo" });
    assert.equal(await auth.canUseAssistant(account.user.id), false);
    await assert.rejects(() => auth.createChannelLinkCode(account.user.id));
    await auth.login("stripe@example.invalid", "qa-only-password-123");
    process.env.STRIPE_PRICE_ID = "price_test";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_qa_not_real";
    process.env.PORTAL_PUBLIC_URL = "https://example.invalid";
    const sdk = new Stripe("sk_test_placeholder");
    const period = Math.floor(Date.now() / 1000) + 86400;
    let status = "active", invoiceStatus = "paid", creates = 0;
    const fake = {
      webhooks: sdk.webhooks,
      customers: { create: async () => ({ id: "cus_qa" }) },
      checkout: { sessions: {
        create: async (params: Stripe.Checkout.SessionCreateParams) => {
          creates++; assert.equal(params.client_reference_id, account.user.id);
          assert.equal(params.line_items?.[0].price, "price_test");
          return { id: "cs_qa", url: "https://checkout.stripe.com/test", status: "open" };
        },
        retrieve: async () => ({ id: "cs_qa", status: "open", subscription: "sub_qa", url: "https://checkout.stripe.com/test" }),
      } },
      subscriptions: { retrieve: async () => ({ id: "sub_qa", status, items: { data: [{ price: { id: "price_test" }, current_period_end: period }] }, latest_invoice: { status: invoiceStatus } }) },
      charges: { retrieve: async () => ({ id: "ch_qa", refunded: true, payment_intent: "pi_qa" }) },
      invoicePayments: { list: async () => ({ data: [{ invoice: "in_qa" }] }) },
      invoices: { retrieve: async () => ({ id: "in_qa", customer: "cus_qa", parent: { subscription_details: { subscription: "sub_qa" } } }) },
    };
    // No real Stripe or Telegram requests; real DB transactions and signature verification.
    (billing as unknown as { client: () => unknown }).client = () => fake;
    const checkouts = await Promise.all([billing.checkout(account.user.id), billing.checkout(account.user.id)]);
    assert.equal(checkouts[0].url, checkouts[1].url); assert.equal(creates, 1);
    await assert.rejects(() => billing.webhook(Buffer.from("{}"), "forged"));
    assert.equal(await auth.canUseAssistant(account.user.id), false);
    async function event(id: string, type = "invoice.paid", created = Math.floor(Date.now() / 1000)) {
      const body = JSON.stringify({ id, type, created, data: { object: { id: type === "charge.refunded" ? "ch_qa" : "in_qa", customer: "cus_qa", parent: { subscription_details: { subscription: "sub_qa" } } } } });
      const header = sdk.webhooks.generateTestHeaderString({ payload: body, secret: process.env.STRIPE_WEBHOOK_SECRET! });
      return billing.webhook(Buffer.from(body), header);
    }
    await Promise.all([event("evt_paid"), event("evt_paid")]);
    assert.equal(await db.billingEvent.count(), 1);
    assert.equal(await auth.canUseAssistant(account.user.id), true);
    const link = await auth.createChannelLinkCode(account.user.id);
    await assert.rejects(() => auth.linkChannel(account.user.id, "evolution", "123", "123", link.code));
    await db.customerAccount.update({ where: { userId: account.user.id }, data: { accessUntil: new Date(0) } });
    assert.equal(await auth.canUseAssistant(account.user.id), false);
    await event("evt_renewal"); assert.equal(await auth.canUseAssistant(account.user.id), true);
    status = "past_due"; invoiceStatus = "open";
    await event("evt_failed", "invoice.payment_failed");
    assert.equal(await auth.canUseAssistant(account.user.id), false);
    // A late paid event must fetch current Stripe state, not blindly grant access.
    await event("evt_old_paid", "invoice.paid", 1);
    assert.equal(await auth.canUseAssistant(account.user.id), false);
    status = "active"; invoiceStatus = "paid";
    await event("evt_recovered"); assert.equal(await auth.canUseAssistant(account.user.id), true);
    await event("evt_refunded", "charge.refunded");
    assert.equal(await auth.canUseAssistant(account.user.id), false);
    await event("evt_after_refund"); assert.equal(await auth.canUseAssistant(account.user.id), false);
    await db.customerAccount.update({ where: { userId: account.user.id }, data: { status: "ACTIVE" } });
    status = "canceled";
    await event("evt_cancelled"); assert.equal(await auth.canUseAssistant(account.user.id), false);
    console.log("✓ Cadastro pago, checkout concorrente, assinatura inválida, duplicatas, renovação, expiração, atraso de eventos, estorno e cancelamento (Stripe simulada; PostgreSQL real isolado).");
  } finally { await app.close(); await cleanup(); }
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });

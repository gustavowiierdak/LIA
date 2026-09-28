import { BadRequestException, ConflictException, Controller, ForbiddenException, HttpCode, Injectable, Post, RawBodyRequest, Req, ServiceUnavailableException } from "@nestjs/common";
import { Request } from "express";
import Stripe = require("stripe");
import { PrismaService } from "../prisma/prisma.service";
import { customerAccessAllowed } from "@assessor/contracts";

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}
  private client() {
    if (!this.configured()) throw new ServiceUnavailableException("As assinaturas ainda não estão disponíveis. A configuração da Stripe está pendente.");
    return new Stripe(process.env.STRIPE_SECRET_KEY!, { timeout: 10000, maxNetworkRetries: 1 });
  }
  private configured() { return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && process.env.STRIPE_PRICE_ID && process.env.PORTAL_PUBLIC_URL); }
  private returnUrl() { return `${process.env.PORTAL_PUBLIC_URL!.replace(/\/$/, "")}/app/subscription`; }
  async status(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { customerAccount: true } });
    return { configured: this.configured(), allowed: customerAccessAllowed(user), status: user.customerAccount?.status, accessUntil: user.customerAccount?.accessUntil, canManage: Boolean(user.customerAccount?.stripeCustomerId) };
  }
  async checkout(userId: string) {
    const stripe = this.client();
    // Serialize checkout creation for this account; Stripe keys also survive an interrupted DB transaction.
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.customerAccount.update({ where: { userId }, data: { updatedAt: new Date() } });
      if (account.status === "SUSPENDED") throw new ForbiddenException("Conta suspensa. Fale com o suporte.");
      if (!account.paymentRequired) throw new ConflictException("Esta conta já possui acesso anterior à assinatura.");
      if (account.stripeSubscriptionId) {
        const subscription = await stripe.subscriptions.retrieve(account.stripeSubscriptionId);
        if (!["canceled", "incomplete_expired"].includes(subscription.status)) throw new ConflictException("Você já tem uma assinatura. Use Gerenciar assinatura.");
      }
      if (account.stripeCheckoutId) {
        const previous = await stripe.checkout.sessions.retrieve(account.stripeCheckoutId);
        if (previous.status === "open" && previous.url) return { url: previous.url };
        if (previous.status === "complete" && !account.stripeSubscriptionId) throw new ConflictException("Estamos aguardando a confirmação do pagamento. Atualize em instantes.");
      }
      const customer = account.stripeCustomerId ?? (await stripe.customers.create({ email: account.email, metadata: { liaUserId: userId } }, { idempotencyKey: `lia-customer-${account.id}` })).id;
      const session = await stripe.checkout.sessions.create({
        mode: "subscription", customer, client_reference_id: userId,
        line_items: [{ price: process.env.STRIPE_PRICE_ID!, quantity: 1 }],
        subscription_data: { metadata: { liaUserId: userId } },
        success_url: `${this.returnUrl()}?payment=processing`, cancel_url: this.returnUrl(),
      }, { idempotencyKey: `lia-checkout-${account.id}-${account.stripeCheckoutId ?? "first"}` });
      await tx.customerAccount.update({ where: { userId }, data: { stripeCustomerId: customer, stripeCheckoutId: session.id, stripeSubscriptionId: null } });
      if (!session.url) throw new ServiceUnavailableException("Checkout indisponível.");
      return { url: session.url };
    }, { timeout: 45000 });
  }
  async manage(userId: string) {
    const stripe = this.client();
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { userId } });
    if (!account.stripeCustomerId) throw new BadRequestException("Ainda não há assinatura para gerenciar.");
    const session = await stripe.billingPortal.sessions.create({ customer: account.stripeCustomerId, return_url: this.returnUrl() });
    return { url: session.url };
  }
  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    const stripe = this.client();
    if (!raw || !signature) throw new BadRequestException("Assinatura do webhook ausente.");
    let event: Stripe.Event;
    try { event = stripe.webhooks.constructEvent(raw, signature, process.env.STRIPE_WEBHOOK_SECRET!); }
    catch { throw new BadRequestException("Assinatura do webhook inválida."); }
    if (!["invoice.paid", "invoice.payment_failed", "customer.subscription.updated", "customer.subscription.deleted", "charge.refunded", "charge.dispute.created"].includes(event.type)) return { received: true };
    const adverse = event.type === "charge.refunded" || event.type === "charge.dispute.created";
    let object = event.data.object as Stripe.Invoice | Stripe.Subscription;
    if (adverse) {
      const chargeRef = event.type === "charge.refunded" ? (event.data.object as Stripe.Charge).id : (event.data.object as Stripe.Dispute).charge;
      const charge = await stripe.charges.retrieve(typeof chargeRef === "string" ? chargeRef : chargeRef.id);
      if (event.type === "charge.refunded" && !charge.refunded) return { received: true }; // Partial refunds retain access.
      const intent = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
      if (!intent) return { received: true };
      const payments = await stripe.invoicePayments.list({ payment: { type: "payment_intent", payment_intent: intent }, limit: 1 });
      const invoiceRef = payments.data[0]?.invoice;
      if (!invoiceRef) return { received: true };
      object = await stripe.invoices.retrieve(typeof invoiceRef === "string" ? invoiceRef : invoiceRef.id);
    }
    const customerId = typeof object.customer === "string" ? object.customer : object.customer?.id;
    const account = customerId ? await this.prisma.customerAccount.findUnique({ where: { stripeCustomerId: customerId } }) : null;
    if (!account) return { received: true };
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.customerAccount.update({ where: { id: account.id }, data: { updatedAt: new Date() } });
      if (await tx.billingEvent.findUnique({ where: { provider_externalId: { provider: "stripe", externalId: event.id } } })) return { received: true };
      const invoice = object as Stripe.Invoice;
      const reference = event.type.startsWith("invoice.") || adverse ? invoice.parent?.subscription_details?.subscription : object.id;
      const subscriptionId = typeof reference === "string" ? reference : reference?.id;
      if (!subscriptionId) return { received: true };
      // Read Stripe's current state under the account lock: delayed events cannot restore stale access.
      const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
      const validPlan = sub.items.data.some((item) => item.price.id === process.env.STRIPE_PRICE_ID);
      const latest = typeof sub.latest_invoice === "object" ? sub.latest_invoice : null;
      const periodEnd = Math.min(...sub.items.data.map((item) => item.current_period_end));
      const paid = validPlan && sub.status === "active" && !sub.pause_collection && latest?.status === "paid" && Number.isFinite(periodEnd);
      const checkout = current.stripeCheckoutId ? await stripe.checkout.sessions.retrieve(current.stripeCheckoutId) : null;
      const checkoutSubscription = typeof checkout?.subscription === "string" ? checkout.subscription : checkout?.subscription?.id;
      const applies = current.paymentRequired && current.status !== "SUSPENDED" && checkoutSubscription === sub.id;
      if (applies) await tx.customerAccount.update({ where: { id: account.id }, data: {
        stripeSubscriptionId: sub.id, billingUpdatedAt: new Date(),
        status: adverse ? "SUSPENDED" : paid ? "ACTIVE" : ["canceled", "incomplete_expired"].includes(sub.status) ? "CANCELLED" : "PAST_DUE",
        accessUntil: paid && !adverse ? new Date(periodEnd * 1000) : null,
      } });
      await tx.billingEvent.create({ data: { userId: account.userId, provider: "stripe", externalId: event.id, kind: event.type, occurredAt: new Date(event.created * 1000), applied: applies } });
      return { received: true };
    }, { timeout: 30000 });
  }
}

@Controller("webhooks/stripe")
export class BillingWebhookController {
  constructor(private readonly billing: BillingService) {}
  @Post()
  @HttpCode(200)
  receive(@Req() request: RawBodyRequest<Request>) { return this.billing.webhook(request.rawBody, request.header("stripe-signature")); }
}

import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import Stripe from "stripe";
import {
  getDb,
  getIntegrationSettings,
  getOrderById,
  type OrderRecord,
} from "@/lib/db";
import { generateProductionPackageForOrder } from "@/lib/production";

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("stripe-signature");

    const integrations = getIntegrationSettings();
    const secretKey =
      integrations.stripe_secret_key?.trim() ||
      process.env.STRIPE_SECRET_KEY ||
      "";
    const webhookSecret =
      integrations.stripe_webhook_secret?.trim() ||
      process.env.STRIPE_WEBHOOK_SECRET ||
      "";

    if (!secretKey || !webhookSecret) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Stripe secret key and webhook secret must be configured in Settings before handling webhooks.",
        },
        { status: 400 }
      );
    }

    if (!signature) {
      return NextResponse.json(
        { ok: false, error: "Missing stripe-signature header." },
        { status: 400 }
      );
    }

    const stripe = new Stripe(secretKey);
    const event = stripe.webhooks.constructEvent(
      rawBody,
      signature,
      webhookSecret
    );

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const d = getDb();

      let order: OrderRecord | undefined;
      if (session.metadata?.order_id) {
        order = getOrderById(session.metadata.order_id);
      }
      if (!order && session.id) {
        order = d
          .prepare("SELECT * FROM orders WHERE stripe_session_id = ?")
          .get(session.id) as unknown as OrderRecord | undefined;
      }

      if (order) {
        d.prepare(
          "UPDATE orders SET payment_status = 'PAID', payment_method = 'Paid via Stripe Checkout' WHERE id = ?"
        ).run(order.id);

        if (!order.print_file) {
          const uploadedFile = session.metadata?.uploaded_print_file
            ? path.join(
                process.cwd(),
                "data",
                "outputs",
                path.basename(session.metadata.uploaded_print_file)
              )
            : undefined;
          const validUpload =
            uploadedFile && fs.existsSync(uploadedFile)
              ? uploadedFile
              : undefined;

          await generateProductionPackageForOrder(order.id, {
            fullRes: false,
            uploadedFilePath: validUpload,
          });
        }
      }
    } else if (event.type === "checkout.session.expired") {
      const session = event.data.object as Stripe.Checkout.Session;
      const d = getDb();
      if (session.metadata?.order_id) {
        d.prepare(
          "UPDATE orders SET payment_method = 'Stripe Checkout (Expired)' WHERE id = ? AND payment_status = 'PENDING'"
        ).run(session.metadata.order_id);
      }
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 400 }
    );
  }
}

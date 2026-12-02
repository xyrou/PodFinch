import crypto from "node:crypto";
import {
  createJob,
  getJobById,
  getOrderById,
  updateJob,
  type JobRecord,
} from "./db";
import { createShippingLabelForOrder, pushTrackingForOrder } from "./goshippo";
import { generateProductionPackageForOrder } from "./production";
import { safeErrorMessage } from "./security";

export const ALLOWED_JOB_KINDS = [
  "GENERATE_FILES",
  "CREATE_LABEL",
  "PUSH_TRACKING",
  "BULK_FULFILL",
] as const;

export type JobKind = (typeof ALLOWED_JOB_KINDS)[number];

const g = globalThis as unknown as {
  __podfinchQueueRunning?: boolean;
};

export function enqueueJob(params: {
  kind: JobKind;
  orderId?: string | null;
  payload?: Record<string, unknown>;
  message?: string;
}): JobRecord {
  const job = createJob({
    id: `JOB-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
    kind: params.kind,
    order_id: params.orderId ?? null,
    message: params.message ?? `Queued ${params.kind}`,
    payload_json: JSON.stringify(params.payload ?? {}),
  });

  void processNextJob();
  return job;
}

export function retryJob(jobId: string): JobRecord | undefined {
  const existing = getJobById(jobId);
  if (!existing) return undefined;
  const updated = updateJob(jobId, {
    status: "QUEUED",
    progress: 0,
    error_text: null,
    message: `Retrying ${existing.kind}`,
  });
  void processNextJob();
  return updated;
}

export async function processNextJob(): Promise<void> {
  if (g.__podfinchQueueRunning) return;
  g.__podfinchQueueRunning = true;

  try {
    const { getDb } = await import("./db");
    while (true) {
      const d = getDb();
      const next = d
        .prepare(
          "SELECT * FROM jobs WHERE status = 'QUEUED' ORDER BY created_at ASC LIMIT 1"
        )
        .get() as unknown as JobRecord | undefined;

      if (!next) break;

      updateJob(next.id, {
        status: "RUNNING",
        progress: 10,
        attempts: next.attempts + 1,
        message: `Running ${next.kind}...`,
        error_text: null,
      });

      try {
        const payload = JSON.parse(next.payload_json || "{}") as Record<
          string,
          unknown
        >;
        let result: unknown = null;

        if (next.kind === "GENERATE_FILES") {
          const orderId = String(next.order_id || payload.orderId || "");
          if (!orderId) throw new Error("Missing orderId for GENERATE_FILES");
          updateJob(next.id, {
            progress: 35,
            message: `Rendering print artwork & Receipt PDF for ${orderId}...`,
          });
          result = await generateProductionPackageForOrder(orderId, {
            fullRes: Boolean(payload.fullRes),
            revision:
              typeof payload.revision === "string"
                ? payload.revision
                : undefined,
            renderNameBanner: Boolean(payload.renderNameBanner),
          });
        } else if (next.kind === "CREATE_LABEL") {
          const orderId = String(next.order_id || payload.orderId || "");
          if (!orderId) throw new Error("Missing orderId for CREATE_LABEL");
          updateJob(next.id, {
            progress: 40,
            message: `Generating UPS 4x6 label for ${orderId}...`,
          });
          result = await createShippingLabelForOrder(orderId);
        } else if (next.kind === "PUSH_TRACKING") {
          const orderId = String(next.order_id || payload.orderId || "");
          if (!orderId) throw new Error("Missing orderId for PUSH_TRACKING");
          updateJob(next.id, {
            progress: 45,
            message: `Pushing tracking for ${orderId}...`,
          });
          result = await pushTrackingForOrder(orderId);
        } else if (next.kind === "BULK_FULFILL") {
          const rawIds = Array.isArray(payload.orderIds)
            ? payload.orderIds.filter((id): id is string => typeof id === "string")
            : [];
          if (rawIds.length === 0) {
            throw new Error("No orderIds provided for BULK_FULFILL");
          }
          const wantFiles = payload.generateFiles !== false;
          const wantLabels = payload.createLabels !== false;
          const items: { orderId: string; ok: boolean; error?: string }[] = [];

          for (let i = 0; i < rawIds.length; i++) {
            const ordId = rawIds[i];
            const pct = Math.min(
              95,
              15 + Math.round(((i + 1) / rawIds.length) * 80)
            );
            updateJob(next.id, {
              progress: pct,
              message: `Processing ${i + 1}/${rawIds.length}: ${ordId}`,
            });
            try {
              const ord = getOrderById(ordId);
              if (!ord) {
                items.push({ orderId: ordId, ok: false, error: "Order not found" });
                continue;
              }
              if (wantFiles && (!ord.print_file || !ord.receipt_file)) {
                await generateProductionPackageForOrder(ordId, {
                  fullRes: false,
                });
              }
              const refreshed = getOrderById(ordId);
              if (wantLabels && refreshed && !refreshed.label_file) {
                await createShippingLabelForOrder(ordId);
              }
              items.push({ orderId: ordId, ok: true });
            } catch (itemErr) {
              items.push({
                orderId: ordId,
                ok: false,
                error: safeErrorMessage(itemErr, "Fulfillment error"),
              });
            }
          }
          const succeeded = items.filter((it) => it.ok).length;
          result = {
            succeededCount: succeeded,
            failedCount: items.length - succeeded,
            items,
          };
        } else {
          throw new Error(`Unsupported job kind: ${next.kind}`);
        }

        updateJob(next.id, {
          status: "COMPLETED",
          progress: 100,
          message: `${next.kind} completed`,
          result_json: JSON.stringify(result),
        });
      } catch (err) {
        updateJob(next.id, {
          status: "FAILED",
          progress: 100,
          message: `${next.kind} failed`,
          error_text: safeErrorMessage(err, "Background job failed."),
        });
      }
    }
  } finally {
    g.__podfinchQueueRunning = false;
  }
}

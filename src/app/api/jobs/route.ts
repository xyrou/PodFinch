import { NextResponse } from "next/server";
import { clearCompletedJobs, getJobById, getJobs } from "@/lib/db";
import {
  ALLOWED_JOB_KINDS,
  enqueueJob,
  retryJob,
  type JobKind,
} from "@/lib/jobQueue";
import { enforceApiSecurity, safeErrorMessage } from "@/lib/security";

function isValidJobKind(val: unknown): val is JobKind {
  return (
    typeof val === "string" &&
    (ALLOWED_JOB_KINDS as readonly string[]).includes(val)
  );
}

export async function GET(req: Request) {
  const denied = enforceApiSecurity(req, {
    requireSameOrigin: false,
    requireAdmin: true,
  });
  if (denied) return denied;

  const jobs = getJobs(40);
  const summary = {
    queued: jobs.filter((j) => j.status === "QUEUED").length,
    running: jobs.filter((j) => j.status === "RUNNING").length,
    completed: jobs.filter((j) => j.status === "COMPLETED").length,
    failed: jobs.filter((j) => j.status === "FAILED").length,
  };

  return NextResponse.json({
    ok: true,
    jobs,
    summary,
  });
}

export async function POST(req: Request) {
  const denied = enforceApiSecurity(req);
  if (denied) return denied;

  try {
    const body = (await req.json()) as {
      action: "enqueue" | "retry" | "clear_completed";
      kind?: string;
      orderId?: string;
      orderIds?: string[];
      fullRes?: boolean;
      revision?: string;
      renderNameBanner?: boolean;
      generateFiles?: boolean;
      createLabels?: boolean;
      jobId?: string;
    };

    if (body.action === "clear_completed") {
      const removed = clearCompletedJobs();
      return NextResponse.json({
        ok: true,
        removed,
        jobs: getJobs(40),
      });
    }

    if (body.action === "retry") {
      if (!body.jobId) {
        return NextResponse.json(
          { ok: false, error: "jobId is required." },
          { status: 400 }
        );
      }
      const existing = getJobById(body.jobId);
      if (!existing) {
        return NextResponse.json(
          { ok: false, error: `Job not found: ${body.jobId}` },
          { status: 404 }
        );
      }
      const retried = retryJob(body.jobId);
      return NextResponse.json({
        ok: true,
        job: retried,
        jobs: getJobs(40),
      });
    }

    if (body.action === "enqueue") {
      if (!isValidJobKind(body.kind)) {
        return NextResponse.json(
          { ok: false, error: `Invalid job kind: ${String(body.kind)}` },
          { status: 400 }
        );
      }

      if (body.kind === "BULK_FULFILL") {
        const orderIds = Array.isArray(body.orderIds)
          ? body.orderIds.filter((id) => typeof id === "string" && id.trim())
          : [];
        if (orderIds.length === 0) {
          return NextResponse.json(
            { ok: false, error: "orderIds array is required." },
            { status: 400 }
          );
        }
        if (orderIds.length > 25) {
          return NextResponse.json(
            { ok: false, error: "Maximum 25 orders per bulk fulfill job." },
            { status: 400 }
          );
        }

        const job = enqueueJob({
          kind: "BULK_FULFILL",
          message: `Queued bulk fulfillment for ${orderIds.length} order(s)`,
          payload: {
            orderIds,
            generateFiles: body.generateFiles !== false,
            createLabels: body.createLabels !== false,
          },
        });
        return NextResponse.json({ ok: true, job, jobs: getJobs(40) });
      }

      if (!body.orderId) {
        return NextResponse.json(
          { ok: false, error: "orderId is required." },
          { status: 400 }
        );
      }

      const job = enqueueJob({
        kind: body.kind,
        orderId: body.orderId,
        message: `Queued ${body.kind} for ${body.orderId}`,
        payload: {
          orderId: body.orderId,
          fullRes: Boolean(body.fullRes),
          revision: body.revision,
          renderNameBanner: Boolean(body.renderNameBanner),
        },
      });
      return NextResponse.json({ ok: true, job, jobs: getJobs(40) });
    }

    return NextResponse.json(
      { ok: false, error: "Unknown job action." },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: safeErrorMessage(err, "Job queue error.") },
      { status: 500 }
    );
  }
}

"use client";

import React, { useEffect, useState } from "react";
import type { JobRecord } from "@/lib/db";
import { useToast } from "@/components/ToastProvider";

export interface JobQueueDrawerProps {
  open: boolean;
  onClose: () => void;
  onJobsChanged?: () => void;
}

export function JobQueueDrawer({
  open,
  onClose,
  onJobsChanged,
}: JobQueueDrawerProps) {
  const toast = useToast();
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchJobs = async () => {
    try {
      const res = await fetch("/api/jobs");
      if (!res.ok) return;
      const data = await res.json();
      if (data.jobs) {
        setJobs(data.jobs);
      }
    } catch {
      // ignore transient polling error
    }
  };

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchJobs().finally(() => setLoading(false));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const hasActive = jobs.some(
      (j) => j.status === "QUEUED" || j.status === "RUNNING"
    );
    if (!hasActive) return;

    const id = setInterval(() => {
      fetchJobs().then(() => {
        onJobsChanged?.();
      });
    }, 2000);
    return () => clearInterval(id);
  }, [open, jobs, onJobsChanged]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleRetry = async (jobId: string) => {
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", jobId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Retry failed.");
      if (data.jobs) setJobs(data.jobs);
      toast.info(`Re-queued job ${jobId}.`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleClearCompleted = async () => {
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear_completed" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Clear failed.");
      if (data.jobs) setJobs(data.jobs);
      toast.info("Cleared completed and failed jobs.");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 animate-[fadeIn_0.15s_ease-out]"
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-lg flex-col border-l border-[#dcd9ce] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#e5e3db] bg-[#faf9f6] px-5 py-4">
          <div>
            <h2 className="text-base font-extrabold text-[#1b1b19]">
              Background Job Queue
            </h2>
            <p className="text-[11px] text-[#6a6a64]">
              Sequential TIFF/PDF rendering, label generation &amp; bulk runs
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClearCompleted}
              className="rounded border border-[#dcd9ce] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1b1b19] hover:bg-[#ebe9e1]"
            >
              Clear Completed
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close job queue"
              className="flex h-8 w-8 items-center justify-center rounded border border-[#dcd9ce] bg-white text-sm font-bold text-[#4a4943] hover:bg-[#ebe9e1]"
            >
              &#10005;
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
          {loading && jobs.length === 0 ? (
            <div className="py-10 text-center text-[#6a6a64]">
              Loading job queue...
            </div>
          ) : jobs.length === 0 ? (
            <div className="rounded border border-dashed border-[#dcd9ce] bg-[#faf9f6] p-8 text-center text-[#6a6a64]">
              No background jobs queued yet. Use &ldquo;Queue Background
              Build&rdquo; or bulk &ldquo;Build Files &amp; Labels&rdquo; to
              enqueue work.
            </div>
          ) : (
            jobs.map((job) => {
              const badgeMap: Record<JobRecord["status"], string> = {
                QUEUED: "bg-stone-200 text-stone-800",
                RUNNING: "bg-sky-100 text-sky-900",
                COMPLETED: "bg-emerald-100 text-emerald-900",
                FAILED: "bg-red-100 text-red-900",
              };
              return (
                <div
                  key={job.id}
                  className="rounded-md border border-[#dcd9ce] bg-[#faf9f6] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-extrabold text-[#1b1b19] truncate">
                        {job.kind}
                      </span>
                      {job.order_id && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] border border-[#dcd9ce]">
                          {job.order_id}
                        </span>
                      )}
                    </div>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${badgeMap[job.status]}`}
                    >
                      {job.status} ({job.progress}%)
                    </span>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e5e3db]">
                    <div
                      className={`h-full transition-all ${
                        job.status === "FAILED"
                          ? "bg-red-600"
                          : job.status === "COMPLETED"
                            ? "bg-emerald-600"
                            : "bg-[#232a1c]"
                      }`}
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#4a4943]">
                    <span className="truncate">{job.message}</span>
                    {job.status === "FAILED" && (
                      <button
                        type="button"
                        onClick={() => handleRetry(job.id)}
                        className="shrink-0 rounded bg-[#232a1c] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-[#2f3826]"
                      >
                        Retry
                      </button>
                    )}
                  </div>

                  {job.error_text && (
                    <div className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-900">
                      {job.error_text}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}

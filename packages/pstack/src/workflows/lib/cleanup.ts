/**
 * Shared policy-driven worktree cleanup for pstack playbooks.
 *
 * Delegates to `@niwa-labs/niwa/flow-code`'s `cleanupWorktree` (`git.worktree.cleanup`) so pin safety,
 * dirty/head guards, and branch preservation live in one place, while never letting cleanup errors
 * fail an already-completed delivery or confirmed merge.
 */

import { cleanupWorktree } from "@niwa-labs/niwa/flow-code";
import type { Worktree, WorktreeCleanupOptions, WorktreeCleanupOutcome, WorktreeCleanupPolicy } from "@niwa-labs/niwa/flow-code";

import { isRefusal } from "./catalog.ts";
import { api, cleanupPolicy } from "./script.ts";

export type { WorktreeCleanupOutcome, WorktreeCleanupPolicy };

export type CleanupSummary = {
  id: string;
  policy: WorktreeCleanupPolicy;
  removed: boolean;
  retainedReason?: string;
  error?: string;
};

/**
 * Clean up a managed worktree under the active cleanup policy (`"on-land"` default, `"always"`, or `"keep"`).
 * Non-fatal cleanup errors are captured and logged instead of failing the playbook.
 */
export async function settleWorktree(
  wt: Pick<Worktree, "id"> & Partial<Worktree>,
  opts: Omit<WorktreeCleanupOptions, "policy"> & { policy?: WorktreeCleanupPolicy } = {},
): Promise<CleanupSummary> {
  const policy = opts.policy ?? (await cleanupPolicy());
  const target: Worktree = {
    id: wt.id,
    description: wt.description ?? "",
    repo: wt.repo ?? "",
    path: wt.path ?? "",
    branch: wt.branch ?? "",
    base: wt.base ?? "",
    baseSha: wt.baseSha ?? "",
  };
  try {
    const out = await cleanupWorktree(target, { ...opts, policy });
    return {
      id: wt.id,
      policy,
      removed: out.removed,
      ...(out.retainedReason === undefined ? {} : { retainedReason: out.retainedReason }),
    };
  } catch (error) {
    if (!isRefusal(error)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    api().log?.(`Worktree cleanup skipped for ${wt.id}: ${message}`);
    return { id: wt.id, policy, removed: false, error: message };
  }
}

/**
 * Clean up a worktree from a failed, blocked, or local-only outcome.
 * Under `"on-land"` and `"keep"`, the checkout is preserved for debugging/inspection;
 * under `"always"`, it is removed unless pinned by another holder.
 */
export async function settleUnlandedWorktree(
  wt: Pick<Worktree, "id"> & Partial<Worktree>,
  opts: { policy?: WorktreeCleanupPolicy } = {},
): Promise<CleanupSummary> {
  const policy = opts.policy ?? (await cleanupPolicy());
  if (policy !== "always") {
    return {
      id: wt.id,
      policy,
      removed: false,
      retainedReason: policy === "keep" ? "policy-keep" : "unlanded",
    };
  }
  return settleWorktree(wt, { policy: "always", landed: false });
}

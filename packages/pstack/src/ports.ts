/**
 * The ports of Benny: what he needs of the host besides pstack itself, as typed contracts that plugins of the owner
 * implement. pstack ships no implementation. A provider plugin offers its port at one of the offer keys below and
 * registers the actions of the port under the names here; pstack reads the offers when it is installed, so a host
 * that lacks a port refuses to enable Benny and names it. A provider is installed before pstack.
 *
 * Three ports: the issue tracker his triage dedupes against and files into, the channel reports come in on and his
 * verdict goes back to, and the control of the product his reproduction drives.
 */

import { actionRef } from "@niwa-labs/niwa/core";
import { offerKey } from "@niwa-labs/niwa/plugin";
import type { OfferKey } from "@niwa-labs/niwa/plugin";
import { z } from "zod";

/** What a provider says of itself when it offers a port. */
export interface PortOffer {
  readonly description: string;
}

/** Where a plugin offers the issue tracker port. */
export const BENNY_TRACKER: OfferKey<PortOffer> = offerKey("pstack.benny.tracker", "pstack");
/** Where a plugin offers the report channel port. */
export const BENNY_CHANNEL: OfferKey<PortOffer> = offerKey("pstack.benny.channel", "pstack");
/** Where a plugin offers the product control port. */
export const BENNY_CONTROL: OfferKey<PortOffer> = offerKey("pstack.benny.control", "pstack");

/** The ports, each with what a host that lacks it is told. */
export const BENNY_PORTS = [
  { key: BENNY_TRACKER, name: "issue tracker", actions: "benny.tracker.*" },
  { key: BENNY_CHANNEL, name: "report channel", actions: "benny.channel.*" },
  { key: BENNY_CONTROL, name: "product control", actions: "benny.control.*" },
] as const;

const text = z.string().min(1);
const cursorSchema = z.string().min(1).max(2048);

// ---- The issue tracker ----

/** An issue of the tracker, as a search shows it. */
export const TrackerIssue = z.strictObject({
  id: text,
  url: text,
  title: text,
  state: z.enum(["open", "closed"]),
  /** The sources (report addresses or links) already linked to the issue. */
  sources: z.array(z.string()),
});
export type TrackerIssue = z.infer<typeof TrackerIssue>;

export const bennyTrackerFind = actionRef("benny.tracker.find", {
  description: "Search the external issue tracker by symptom text, state, or report source link (default limit 10).",
  input: z.strictObject({
    text: text.describe("Error signature, symptom, or area keywords"),
    state: z.enum(["open", "closed", "any"]).default("any").describe('Issue state filter ("any" default, "open", or "closed")'),
    source: text.optional().describe("Report source address or link to check existing linkage"),
    limit: z.number().int().min(1).max(100).optional().describe("Max issues per page (default 10, max 100)"),
    cursor: cursorSchema.optional().describe("Pagination cursor from previous nextCursor"),
  }),
  output: z.strictObject({
    items: z.array(TrackerIssue),
    nextCursor: z.string().min(1).optional(),
    hasMore: z.literal(true).optional(),
  }),
});

export const bennyTrackerCreate = actionRef("benny.tracker.create", {
  description: "Create an issue in the external tracker linked back to the report source.",
  input: z.strictObject({
    title: text.describe("Concise issue title"),
    body: text.describe("Self-contained reproduction and symptom body"),
    source: text.describe("Originating report link or channel address"),
    labels: z.array(text).optional().describe("Optional tracker labels"),
  }),
  output: z.strictObject({ id: text, url: text }),
});

export const bennyTrackerComment = actionRef("benny.tracker.comment", {
  description: "Append a recurrence note and optional report source link to an existing tracker issue.",
  input: z.strictObject({
    id: text.describe("Tracker issue id"),
    note: text.describe("Recurrence summary note"),
    source: text.optional().describe("Recurring report link or channel address"),
  }),
  output: z.strictObject({ ok: z.literal(true) }),
});

export const bennyTrackerLinkPr = actionRef("benny.tracker.link-pr", {
  description: "Link a pull request subject or URL to an existing tracker issue without closing it.",
  input: z.strictObject({
    id: text.describe("Tracker issue id"),
    pr: text.describe('Pull request subject ("host/path/pr/N") or web URL'),
  }),
  output: z.strictObject({ ok: z.literal(true) }),
});

// ---- The report channel ----

export const bennyChannelReply = actionRef("benny.channel.reply", {
  description: "Post a reply inside the original report thread identified by source.",
  input: z.strictObject({
    source: text.describe("Report channel thread address from benny.report"),
    text: text.describe("Reply text posted to that thread"),
  }),
  output: z.strictObject({ id: text }),
});

export const bennyChannelNotify = actionRef("benny.channel.notify", {
  description: "Post a Benny triage or reproduction update to the owner's operations channel.",
  input: z.strictObject({
    text: text.describe("Status message text"),
    source: text.optional().describe("Optional related report source address"),
  }),
  output: z.strictObject({ id: text }),
});

// ---- The product control ----

export const bennyControlCapabilities = actionRef("benny.control.capabilities", {
  description: "Query which product features and UI control actions (bring-up, drive, inspect, capture) the test driver supports.",
  input: z.strictObject({
    feature: text.optional().describe("Filter to one mapped product feature"),
    section: z.enum(["features", "missing"]).optional().describe('Paginate "features" or "missing" capabilities'),
    limit: z.number().int().min(1).max(100).optional().describe("Max items per page (default 20, max 100)"),
    cursor: cursorSchema.optional().describe("Pagination cursor from previous nextCursor"),
  }),
  output: z.strictObject({
    features: z.array(z.string()),
    missing: z.array(z.string()),
    totalFeatures: z.number().int().nonnegative().optional(),
    totalMissing: z.number().int().nonnegative().optional(),
    nextCursor: z.string().min(1).optional(),
    hasMore: z.literal(true).optional(),
  }),
});

export const bennyControlBringUp = actionRef("benny.control.bring-up", {
  description: "Launch the product built from worktree at revision in its test environment, returning session id and window markers.",
  input: z.strictObject({
    revision: text.describe("Git commit or revision under test"),
    worktree: text.describe("Worktree path containing the build"),
    feature: text.optional().describe("Optional mapped feature fixture to initialize"),
    artifacts: text.describe("Directory path for storing captures and logs"),
    section: z.literal("markers").optional().describe('Paginate "markers" on stored bring-up receipt'),
    limit: z.number().int().min(1).max(100).optional().describe("Max markers per page (default 20, max 100)"),
    cursor: cursorSchema.optional().describe("Pagination cursor for stored bring-up receipt"),
  }),
  output: z.strictObject({
    session: text,
    markers: z.array(z.string()),
    confirmed: text,
    totalMarkers: z.number().int().nonnegative().optional(),
    nextCursor: z.string().min(1).optional(),
    hasMore: z.literal(true).optional(),
  }),
});

export const bennyControlDrive = actionRef("benny.control.drive", {
  description: "Perform one real user UI interaction step on a running product test session and return observed changes.",
  input: z.strictObject({
    session: text.describe("Control session id from benny.control.bring-up"),
    step: text.describe("User interaction to perform (click, type, key, navigate)"),
    feature: text.optional().describe("Optional mapped feature context"),
    state: text.optional().describe("Optional safe fixture state to reach"),
    receipt: text.optional().describe("Optional stored step receipt id to disambiguate byte-offset re-reads from a fresh step"),
    offsetBytes: z.number().int().nonnegative().optional().describe("UTF-8 byte offset on stored step output"),
    maxBytes: z.number().int().min(1).max(32_768).optional().describe("Max observed output bytes (default 4096, max 32768)"),
  }),
  output: z.strictObject({
    observed: z.string(),
    receipt: text.optional(),
    offsetBytes: z.number().int().nonnegative().optional(),
    nextOffsetBytes: z.number().int().nonnegative().optional(),
    totalBytes: z.number().int().nonnegative().optional(),
    truncated: z.literal(true).optional(),
  }),
});

export const bennyControlInspect = actionRef("benny.control.inspect", {
  description: "Read accessibility tree, view hierarchy, logs, or exposed diagnostics from a running product test session.",
  input: z.strictObject({
    session: text.describe("Control session id from benny.control.bring-up"),
    query: text.describe("Read-only inspection target or selector"),
    receipt: text.optional().describe("Optional pinned inspection receipt id to disambiguate byte-offset re-reads from a fresh snapshot"),
    offsetBytes: z.number().int().nonnegative().optional().describe("UTF-8 byte offset on pinned inspection snapshot"),
    maxBytes: z.number().int().min(1).max(32_768).optional().describe("Max state bytes returned (default 4096, max 32768)"),
  }),
  output: z.strictObject({
    state: z.string(),
    receipt: text.optional(),
    offsetBytes: z.number().int().nonnegative().optional(),
    nextOffsetBytes: z.number().int().nonnegative().optional(),
    totalBytes: z.number().int().nonnegative().optional(),
    truncated: z.literal(true).optional(),
  }),
});

export const bennyControlScreenshot = actionRef("benny.control.screenshot", {
  description: "Capture a window screenshot of a product test session to path with product-identifying chrome.",
  input: z.strictObject({
    session: text.describe("Control session id from benny.control.bring-up"),
    path: text.describe("Destination image file path"),
  }),
  output: z.strictObject({ path: text, marker: text }),
});

export const bennyControlRecord = actionRef("benny.control.record", {
  description: "Start or stop screen recording of a product test session to path.",
  input: z.strictObject({
    session: text.describe("Control session id from benny.control.bring-up"),
    op: z.enum(["start", "stop"]).describe('Recording operation ("start" or "stop")'),
    path: text.describe("Destination video file path"),
  }),
  output: z.strictObject({ path: text, startedAt: z.string().optional(), stoppedAt: z.string().optional() }),
});

export const bennyControlCleanup = actionRef("benny.control.cleanup", {
  description: "Stop processes and remove disposable test workspaces created for a product test session.",
  input: z.strictObject({
    session: text.describe("Control session id from benny.control.bring-up"),
    section: z.enum(["stopped", "retained"]).optional().describe('Paginate "stopped" or "retained" items'),
    limit: z.number().int().min(1).max(100).optional().describe("Max items per page (default 20, max 100)"),
    cursor: cursorSchema.optional().describe("Pagination cursor for stored cleanup receipt"),
  }),
  output: z.strictObject({
    stopped: z.array(z.string()),
    retained: z.array(z.string()),
    totalStopped: z.number().int().nonnegative().optional(),
    totalRetained: z.number().int().nonnegative().optional(),
    nextCursor: z.string().min(1).optional(),
    hasMore: z.literal(true).optional(),
  }),
});

/** The actions of each port, as a script lists them in its `uses` and a session is shown them. */
export const TRACKER_ACTIONS = ["benny.tracker.find", "benny.tracker.create", "benny.tracker.comment", "benny.tracker.link-pr"] as const;
export const CHANNEL_ACTIONS = ["benny.channel.reply", "benny.channel.notify"] as const;
export const CONTROL_ACTIONS = [
  "benny.control.capabilities",
  "benny.control.bring-up",
  "benny.control.drive",
  "benny.control.inspect",
  "benny.control.screenshot",
  "benny.control.record",
  "benny.control.cleanup",
] as const;

/** Every action reference of the three ports. */
export const PORT_ACTIONS = [
  bennyTrackerFind,
  bennyTrackerCreate,
  bennyTrackerComment,
  bennyTrackerLinkPr,
  bennyChannelReply,
  bennyChannelNotify,
  bennyControlCapabilities,
  bennyControlBringUp,
  bennyControlDrive,
  bennyControlInspect,
  bennyControlScreenshot,
  bennyControlRecord,
  bennyControlCleanup,
] as const;

/**
 * pstack: delivery playbooks run as niwa's built-in workflows. The entry routes a request to the playbook it needs;
 * the suite tries every new version of them on scenarios before the host runs it.
 */

export { PSTACK_NEEDS, pstack } from "./composition.ts";
export type { PstackCompositionOptions } from "./composition.ts";
export { codeResearch } from "./extensions.ts";
export type { CodeResearchOptions, PstackExtension } from "./extensions.ts";
export { addressingOf } from "./binding.ts";
export type { Binding } from "./binding.ts";
export { AuthorRefusal, authorLaunch } from "./author.ts";
export type { AuthorRefusalCode } from "./author.ts";
export { BENNY, ENTRY, GATED, PLAYBOOKS, SUITE, SUITE_BUILTIN, SYNC, SYNC_BUILTIN, UNGATED, gatedOf, scriptOf } from "./catalog.ts";
export type { Builtin } from "./catalog.ts";
export {
  BENNY_CHANNEL,
  BENNY_CONTROL,
  BENNY_PORTS,
  BENNY_TRACKER,
  CHANNEL_ACTIONS,
  CONTROL_ACTIONS,
  TRACKER_ACTIONS,
  TrackerIssue,
  bennyChannelNotify,
  bennyChannelReply,
  bennyControlBringUp,
  bennyControlCapabilities,
  bennyControlCleanup,
  bennyControlDrive,
  bennyControlInspect,
  bennyControlRecord,
  bennyControlScreenshot,
  bennyTrackerComment,
  bennyTrackerCreate,
  bennyTrackerFind,
  bennyTrackerLinkPr,
} from "./ports.ts";
export type { PortOffer } from "./ports.ts";
export { CLEANUP_POLICIES } from "./task-profile.ts";
export type { PstackTaskProfile } from "./task-profile.ts";
export type { WorktreeCleanupPolicy } from "@niwa-labs/niwa/flow-code";
export { pstackSeat, pstackPreflight } from "./routing.ts";
export type { PstackRouteContext, PstackProfiles } from "./routing.ts";
export { pstackPlugin } from "./plugin.ts";
export type { BennyOptions, PstackOptions } from "./plugin.ts";
export { BennyReported, SessionAddress, bennyReport, pstackAuthorOptions, pstackRoles } from "./records.ts";
export { GO, VERDICTS, decide, goCovers, goDigest, goSubject, mayGiveGo, mergeRequirements } from "./policy.ts";
export type { Found, MergeSubject, PlanRevision, Required } from "./policy.ts";
export { isLockfile, isManifest, trunkKind } from "./trunk.ts";
export type { TrunkFacts, TrunkKind } from "./trunk.ts";
export { AUTHOR_FIELDS, AuthorRole, Roles, SEAT_FIELDS, SeatRole } from "./roles.ts";
export type { AuthorRoleInput, RolesInput, SeatRoleInput } from "./roles.ts";
export { createPstackSurface, pstackUiModule } from "./surface.ts";
export type {
  BennyReportStatus,
  PstackBennyRow,
  PstackBennySafeRow,
  PstackPrLink,
  PstackRunRow,
  PstackRunSafeRow,
  PstackSurfaces,
} from "./surface.ts";
export { refreshUpstream, playbookNames } from "./upstream.ts";
export type { UpstreamSource } from "./upstream.ts";
export { accept, advance, analyze, assemble, formatMapping, formatReport, parseMapping } from "@niwa-labs/niwa/upstream-map";
export type { AssembledText, Mapping, Report } from "@niwa-labs/niwa/upstream-map";

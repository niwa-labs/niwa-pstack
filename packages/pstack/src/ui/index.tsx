/** UI module entry for `@niwa-labs/niwa-pstack`. */

import type { UiModuleBundle } from "@niwa-labs/niwa/ui";

import { PstackPrSectionScreen } from "./pr-section.tsx";
import { PstackStudioScreen } from "./studio.tsx";

export { PstackStudioScreen, type PstackStudioParams } from "./studio.tsx";
export { PstackPrSectionScreen, type PstackPrParams } from "./pr-section.tsx";
export { RunComposer } from "./composer.tsx";
export { PstackDecisionCard } from "./decisions.tsx";
export { PstackRunDetail } from "./run-detail.tsx";
export { BennyTriageTab } from "./benny-tab.tsx";
export { PstackRolesTab } from "./roles-tab.tsx";

const bundle: UiModuleBundle = {
  id: "pstack",
  screens: {
    "pstack.studio": PstackStudioScreen,
    "pstack.pr": PstackPrSectionScreen,
  },
};

export default bundle;

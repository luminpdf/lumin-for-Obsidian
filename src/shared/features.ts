/**
 * Features that are built and tested but switched off in this version.
 *
 * `signing` covers the whole signature flow: send for signature, status
 * checks and polling, cancel, and download of the signed copy. It is off
 * because Lumin's signature API is on a paid quota (docs/DECISIONS.md D-28).
 * While it is off the plugin registers no signing command or menu item and
 * `CloudService` refuses every signature call, so no `/signature_request`
 * request is ever made.
 *
 * To turn it back on, set `signing` to true here. Nothing else needs to change.
 */
export interface FeatureFlags {
	signing: boolean;
}

export const FEATURES: Readonly<FeatureFlags> = { signing: false };

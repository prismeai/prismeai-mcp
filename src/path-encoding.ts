/**
 * Encodes a user-supplied value (automation slug, app slug, instance slug...)
 * so it fits in ONE URL path segment.
 *
 * Slugs with "/" are common ("v1/agents/agent_id"): left raw, each "/" starts
 * a new path segment and the API answers 404.
 *
 * A value that is already percent-encoded ("v1%2Fagents%2Fagent_id") is
 * decoded first, so it is not encoded twice. A value with a "%" that is not a
 * valid escape ("100%done") is encoded as-is.
 */
export function encodePathSegment(value: string): string {
    let decoded = value;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        // Not a percent-encoded value: keep it as given.
    }
    return encodeURIComponent(decoded);
}

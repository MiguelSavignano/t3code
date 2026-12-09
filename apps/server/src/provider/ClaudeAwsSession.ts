import type { AwsSessionStatus, ThreadId } from "@t3tools/contracts";

const MAX_STATUS_AGE_MS = 90_000;
const MAX_THREADS = 256;
const snapshots = new Map<ThreadId, { status: AwsSessionStatus; expiresAt: number }>();

export function recordClaudeAwsSession(threadId: ThreadId, text: unknown, now: number): void {
  if (typeof text !== "string" || text.length > 512) return;
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return;
  }
  if (typeof payload !== "object" || payload === null || !("state" in payload)) return;
  const { state } = payload;
  if (state !== "connected" && state !== "signed-out" && state !== "unavailable") return;
  const profile = "profile" in payload ? payload.profile : null;
  snapshots.delete(threadId);
  snapshots.set(threadId, {
    status: {
      state,
      profile:
        state === "connected" && typeof profile === "string" && profile.length <= 128
          ? profile
          : null,
    },
    expiresAt: now + MAX_STATUS_AGE_MS,
  });
  const oldest = snapshots.keys().next().value;
  if (snapshots.size > MAX_THREADS && oldest !== undefined) snapshots.delete(oldest);
}

export function readClaudeAwsSession(threadId: ThreadId, now: number): AwsSessionStatus | null {
  const snapshot = snapshots.get(threadId);
  if (!snapshot) return null;
  if (snapshot.expiresAt > now) return snapshot.status;
  snapshots.delete(threadId);
  return null;
}

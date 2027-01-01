import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { RenderErrorBoundary } from "../RenderErrorBoundary";
import { ComposerAwsSession } from "./ComposerAwsSession";
import { ComposerSessionTools } from "./ComposerSessionTools";

interface Props {
  readonly environmentId: EnvironmentId;
  readonly thread: ScopedThreadRef | null;
}

// A failed mod must leave the prompt, send button and other mod usable.
export function ComposerSimpleMods({ environmentId, thread }: Props) {
  return (
    <>
      <RenderErrorBoundary fallback={null} resetKeys={[environmentId]}>
        <ComposerAwsSession environmentId={environmentId} />
      </RenderErrorBoundary>
      <RenderErrorBoundary fallback={null} resetKeys={[environmentId, thread?.threadId]}>
        <ComposerSessionTools thread={thread} />
      </RenderErrorBoundary>
    </>
  );
}

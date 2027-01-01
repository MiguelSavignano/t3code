import {
  type AwsProfileInput,
  OrchestrationV2GetThreadProjectionError,
  type ThreadId,
  WS_METHODS,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { ProjectionStoreThreadNotFoundError } from "../orchestration-v2/ProjectionStore.ts";
import { readSessionToolHistory } from "../orchestration-v2/SessionToolHistory.ts";
import type { ThreadManagementServiceShape } from "../orchestration-v2/ThreadManagementService.ts";
import type { AwsSession } from "../provider/AwsSession.ts";

export function awsHandlers(awsSession: typeof AwsSession.Service) {
  return {
    [WS_METHODS.serverGetAwsSession]: () => awsSession.read,
    [WS_METHODS.serverAwsSignIn]: (input: AwsProfileInput) => awsSession.signIn(input),
    [WS_METHODS.serverAwsSignOut]: (input: AwsProfileInput) => awsSession.signOut(input),
  };
}

export function sessionHistoryHandler(
  threadManagement: Pick<ThreadManagementServiceShape, "getThreadRecords">,
  sql: SqlClient.SqlClient,
) {
  return Effect.fn("Ws.getSessionToolHistory")(
    function* ({ threadId }: { readonly threadId: ThreadId }) {
      const { thread } = yield* threadManagement.getThreadRecords(threadId, []);
      if (thread.deletedAt !== null) {
        return yield* new ProjectionStoreThreadNotFoundError({ threadId });
      }
      return yield* readSessionToolHistory(threadId);
    },
    (effect, { threadId }) =>
      effect.pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
        Effect.mapError(
          (cause) =>
            new OrchestrationV2GetThreadProjectionError({
              threadId,
              message: "Failed to load session tool history",
              cause,
            }),
        ),
      ),
  );
}

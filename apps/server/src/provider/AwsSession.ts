import type { AwsSessionStatus } from "@t3tools/contracts";
import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const UNAVAILABLE: AwsSessionStatus = { state: "unavailable", profile: null };
const SIGNED_OUT: AwsSessionStatus = { state: "signed-out", profile: null };
const SIGNED_OUT_ERROR =
  /unable to locate credentials|expiredtoken|invalidclienttokenid|unrecognizedclientexception|error loading sso token|please reauthenticate with ['"]aws login['"]|token has expired|invalidgrant|invalid_grant|no credentials/i;

export const readAwsSession = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const environment = yield* HostProcess.Environment;
  const child = yield* spawner.spawn(
    ChildProcess.make(
      "aws",
      ["sts", "get-caller-identity", "--query", "Account", "--output", "text"],
      {
        stdin: "ignore",
        stdout: "ignore",
        env: { AWS_PAGER: "", AWS_CLI_AUTO_PROMPT: "off" },
        extendEnv: true,
      },
    ),
  );
  const [stderr, exitCode] = yield* Effect.all(
    [collectUint8StreamText({ stream: child.stderr, maxBytes: 4096 }), child.exitCode],
    { concurrency: "unbounded" },
  );
  if (exitCode !== 0) return SIGNED_OUT_ERROR.test(stderr.text) ? SIGNED_OUT : UNAVAILABLE;

  const profile = environment.AWS_DEFAULT_PROFILE?.trim() || environment.AWS_PROFILE?.trim();
  return {
    state: "connected",
    profile: profile && profile.length <= 128 ? profile : null,
  } satisfies AwsSessionStatus;
}).pipe(
  Effect.scoped,
  Effect.timeout("6 seconds"),
  Effect.orElseSucceed(() => UNAVAILABLE),
);

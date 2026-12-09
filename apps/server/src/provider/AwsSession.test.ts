import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { ChildProcessSpawner } from "effect/process";

import { readAwsSession } from "./AwsSession.ts";

it.effect.each([
  [
    "Error loading login session token: Unable to load a existing login session. Please reauthenticate with 'aws login'.",
    "signed-out",
  ],
  ["Unable to locate credentials.", "signed-out"],
  ["Could not connect to the endpoint URL.", "unavailable"],
])("classifies AWS CLI failure %j", ([message, state]) =>
  Effect.gen(function* () {
    const exitCode = ChildProcessSpawner.ExitCode(255);
    const spawner = ChildProcessSpawner.make(() =>
      Effect.succeed(
        ChildProcessSpawner.makeHandle({
          pid: ChildProcessSpawner.ProcessId(1),
          exitCode: Effect.succeed(exitCode),
          exitStatus: Effect.succeed({ _tag: "Exited", code: exitCode }),
          isRunning: Effect.succeed(false),
          kill: () => Effect.void,
          unref: Effect.succeed(Effect.void),
          stdin: Sink.drain,
          stdout: Stream.empty,
          stderr: Stream.make(new TextEncoder().encode(message)),
          all: Stream.empty,
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty,
        }),
      ),
    );

    const status = yield* readAwsSession.pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    );
    expect(status).toEqual({ state, profile: null });
  }),
);

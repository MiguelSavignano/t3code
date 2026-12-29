import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import * as AwsSession from "./AwsSession.ts";

const READER = "arn:aws:iam::123456789012:user/reader";
const ADMIN = "arn:aws:iam::123456789012:user/admin";
const CONFIG = `[default]
login_session = ${READER}
[profile admin]
region = eu-west-1
login_session = ${ADMIN}
[profile reader]
login_session = ${READER}
[profile keys]
region = eu-west-1
[sso-session other]
login_session = ignored
`;
const SIGN_IN_PAGE = "https://eu-west-1.signin.aws.amazon.com/v1/authorize?state=abc";
const EXPIRED =
  "Error loading login session token: Unable to load a existing login session, Please reauthenticate with 'aws login'.";

interface Reply {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: Effect.Effect<number>;
}

/** The service against a fake `aws`; `calls` holds the arguments of each run. */
const setup = Effect.fn(function* (
  reply: (args: ReadonlyArray<string>) => Reply,
  environment: NodeJS.ProcessEnv = {},
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const directory = yield* fileSystem.makeTempDirectoryScoped();
  const configFile = `${directory}/config`;
  yield* fileSystem.writeFileString(configFile, CONFIG);
  const calls: string[] = [];
  const bytes = (text = "") => Stream.make(new TextEncoder().encode(text));
  const spawner = ChildProcessSpawner.make((command) => {
    const args = ChildProcess.isStandardCommand(command) ? command.args.map(String) : [];
    calls.push(args.join(" "));
    const result = reply(args);
    const exitCode = (result.exitCode ?? Effect.succeed(0)).pipe(
      Effect.map(ChildProcessSpawner.ExitCode),
    );
    return Effect.succeed(
      ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode,
        exitStatus: Effect.map(exitCode, (code) => ({ _tag: "Exited", code })),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: bytes(result.stdout),
        stderr: bytes(result.stderr),
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      }),
    );
  });
  const context = yield* Layer.build(
    AwsSession.layer.pipe(
      Layer.provide(Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner)),
      Layer.provide(
        Layer.succeed(HostProcess.Environment, { AWS_CONFIG_FILE: configFile, ...environment }),
      ),
    ),
  );
  const session = yield* AwsSession.AwsSession.pipe(Effect.provide(context));
  return { session, calls };
});

const readerOnly = (args: ReadonlyArray<string>): Reply =>
  args.includes("admin") && args[0] === "sts"
    ? { stderr: EXPIRED, exitCode: Effect.succeed(255) }
    : { stdout: `${READER}\n` };

it.layer(NodeServices.layer)("AwsSession", (it) => {
  it.effect("reports the user in use and every aws login session once", () =>
    Effect.gen(function* () {
      const { session, calls } = yield* setup(readerOnly);
      expect(yield* session.read).toEqual({
        state: "connected",
        user: "reader",
        profile: "default",
        sessions: [
          {
            user: "reader",
            profiles: ["default", "reader"],
            active: true,
            state: "connected",
            signInUrl: null,
            signInFailed: false,
          },
          {
            user: "admin",
            profiles: ["admin"],
            active: false,
            state: "signed-out",
            signInUrl: null,
            signInFailed: false,
          },
        ],
      });
      expect(calls).toHaveLength(2);
    }),
  );

  it.effect("follows AWS_PROFILE before AWS_DEFAULT_PROFILE, as the CLI does", () =>
    Effect.gen(function* () {
      const { session } = yield* setup(readerOnly, {
        AWS_PROFILE: "admin",
        AWS_DEFAULT_PROFILE: "reader",
      });
      expect(yield* session.read).toMatchObject({ state: "signed-out", profile: "admin" });
    }),
  );

  it.effect("does not name a login session as the active one when the environment has keys", () =>
    Effect.gen(function* () {
      const { session } = yield* setup(
        (args) =>
          args.includes("--profile")
            ? readerOnly(args)
            : { stdout: "arn:aws:iam::123456789012:user/robot" },
        { AWS_ACCESS_KEY_ID: "key" },
      );
      const status = yield* session.read;
      expect(status).toMatchObject({ state: "connected", user: "robot", profile: null });
      expect(status.sessions.some(({ active }) => active)).toBe(false);
    }),
  );

  it.effect("reports a network failure as unavailable, not as signed out", () =>
    Effect.gen(function* () {
      const { session } = yield* setup(() => ({
        stderr: "Could not connect to the endpoint URL.",
        exitCode: Effect.succeed(255),
      }));
      expect((yield* session.read).state).toBe("unavailable");
    }),
  );

  it.effect("signs a profile in and sees the new session when aws login ends", () =>
    Effect.gen(function* () {
      const browser = yield* Deferred.make<number>();
      let signedIn = false;
      const { session, calls } = yield* setup((args) => {
        if (args[0] === "login") {
          return { stdout: `Open:\n\n${SIGN_IN_PAGE}\n`, exitCode: Deferred.await(browser) };
        }
        return signedIn && args.includes("admin") ? { stdout: ADMIN } : readerOnly(args);
      });
      yield* session.read;
      expect(yield* session.signIn({ profile: "admin" })).toEqual({ url: SIGN_IN_PAGE });
      // A second click joins the sign-in under way.
      yield* session.signIn({ profile: "admin" });
      expect(calls.filter((call) => call === "login --profile admin")).toHaveLength(1);
      expect((yield* session.read).sessions[1]).toMatchObject({ signInUrl: SIGN_IN_PAGE });

      signedIn = true;
      yield* Deferred.succeed(browser, 0);
      yield* Effect.yieldNow.pipe(
        Effect.andThen(session.read),
        Effect.repeat({ until: (status) => status.sessions[1]?.signInUrl === null }),
      );
      expect((yield* session.read).sessions[1]).toMatchObject({
        state: "connected",
        active: false,
        signInFailed: false,
      });
    }),
  );

  it.effect("flags a sign-in the CLI refused and clears it on sign-out", () =>
    Effect.gen(function* () {
      const browser = yield* Deferred.make<number>();
      const { session } = yield* setup((args) =>
        args[0] === "login"
          ? { stdout: `${SIGN_IN_PAGE}\n`, exitCode: Deferred.await(browser) }
          : readerOnly(args),
      );
      yield* session.signIn({ profile: "admin" });
      yield* Deferred.succeed(browser, 255);
      const status = yield* Effect.yieldNow.pipe(
        Effect.andThen(session.read),
        Effect.repeat({ until: ({ sessions }) => sessions[1]?.signInUrl === null }),
      );
      expect(status.sessions[1]?.signInFailed).toBe(true);
      yield* session.signOut({ profile: "admin" });
      expect((yield* session.read).sessions[1]?.signInFailed).toBe(false);
    }),
  );

  it.effect("cancels a waiting sign-in without calling it a failure", () =>
    Effect.gen(function* () {
      const { session, calls } = yield* setup((args) =>
        args[0] === "login"
          ? { stdout: `${SIGN_IN_PAGE}\n`, exitCode: Effect.never }
          : readerOnly(args),
      );
      yield* session.signIn({ profile: "admin" });
      yield* session.signOut({ profile: "admin" });
      expect((yield* session.read).sessions[1]).toMatchObject({
        signInUrl: null,
        signInFailed: false,
      });
      expect(calls).not.toContain("logout --profile admin");
    }),
  );

  it.effect("refuses a profile that does not use aws login", () =>
    Effect.gen(function* () {
      const { session, calls } = yield* setup(readerOnly);
      const error = yield* session.signIn({ profile: "keys" }).pipe(Effect.flip);
      expect(error.message).toContain('"keys"');
      expect(calls).toEqual([]);
    }),
  );
});

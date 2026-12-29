import { AwsSignInError, type AwsProfileInput, type AwsSessionStatus } from "@t3tools/contracts";
import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

type AwsIdentity = Pick<AwsSessionStatus, "state" | "user">;

interface LoginSession {
  /** The ARN `aws login` pinned. The CLI caches credentials per ARN, so its profiles share them. */
  readonly arn: string;
  readonly profiles: ReadonlyArray<string>;
}

interface PendingSignIn {
  readonly url: Deferred.Deferred<string, AwsSignInError>;
  readonly fiber: Fiber.Fiber<void>;
  link: string | null;
}

const UNAVAILABLE: AwsIdentity = { state: "unavailable", user: null };
const SIGNED_OUT: AwsIdentity = { state: "signed-out", user: null };
const SIGNED_OUT_ERROR =
  /unable to locate credentials|expiredtoken|invalidclienttokenid|unrecognizedclientexception|error loading (?:sso|login session) token|please reauthenticate with ['"]aws login['"]|token has expired|session has expired|invalidgrant|invalid_grant|no credentials/i;
const SIGN_IN_URL = /https:\/\/[^\s]*signin\.aws\.amazon\.com\/[^\s]+(?=\s)/;

const userFromArn = (arn: string) => arn.trim().split(/[/:]/).pop() || null;

/** Profiles of `~/.aws/config` that sign in with `aws login`, grouped by the identity they share. */
export function parseLoginSessions(config: string): ReadonlyArray<LoginSession> {
  const sessions = new Map<string, string[]>();
  let profile: string | null = null;
  for (const line of config.split(/\r?\n/)) {
    const section = /^\s*\[\s*(.+?)\s*\]/.exec(line)?.[1];
    if (section !== undefined) {
      profile =
        section === "default"
          ? section
          : (/^profile\s+["']?(.+?)["']?$/.exec(section)?.[1] ?? null);
      continue;
    }
    const arn = /^login_session\s*=\s*(\S+)/.exec(line)?.[1];
    if (arn === undefined || profile === null) continue;
    sessions.set(arn, [...(sessions.get(arn) ?? []), profile]);
  }
  return Array.from(sessions, ([arn, profiles]) => ({ arn, profiles }));
}

/** Reads and changes the AWS CLI sessions of this environment. */
export class AwsSession extends Context.Service<
  AwsSession,
  {
    readonly read: Effect.Effect<AwsSessionStatus>;
    /** Starts `aws login` and answers with its page; `read` reports when it ends. */
    readonly signIn: (
      input: AwsProfileInput,
    ) => Effect.Effect<{ readonly url: string }, AwsSignInError>;
    /** Ends the session, or a sign-in still waiting for the browser. */
    readonly signOut: (input: AwsProfileInput) => Effect.Effect<void, AwsSignInError>;
  }
>()("t3/provider/AwsSession") {}

const make = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const environment = yield* HostProcess.Environment;
  const home = yield* HostProcess.HomeDirectory;
  const scope = yield* Scope.Scope;
  const pending = new Map<string, PendingSignIn>();
  const failed = new Set<string>();

  const spawnAws = (args: ReadonlyArray<string>) =>
    spawner.spawn(
      ChildProcess.make("aws", args, {
        // `aws login` asks before replacing a profile's user. Without input it stops instead.
        stdin: "ignore",
        env: { AWS_PAGER: "", AWS_CLI_AUTO_PROMPT: "off" },
        extendEnv: true,
      }),
    );

  const runAws = Effect.fn("AwsSession.runAws")(function* (args: ReadonlyArray<string>) {
    const child = yield* spawnAws(args);
    const [stdout, stderr, exitCode] = yield* Effect.all(
      [
        collectUint8StreamText({ stream: child.stdout, maxBytes: 4096 }),
        collectUint8StreamText({ stream: child.stderr, maxBytes: 4096 }),
        child.exitCode,
      ],
      { concurrency: "unbounded" },
    );
    return { stdout: stdout.text, stderr: stderr.text, exitCode };
  }, Effect.scoped);

  const identify = Effect.fn("AwsSession.identify")(
    function* (profile: string | null) {
      const result = yield* runAws([
        "sts",
        "get-caller-identity",
        "--query",
        "Arn",
        "--output",
        "text",
        ...(profile === null ? [] : ["--profile", profile]),
      ]);
      if (result.exitCode !== 0)
        return SIGNED_OUT_ERROR.test(result.stderr) ? SIGNED_OUT : UNAVAILABLE;
      return { state: "connected", user: userFromArn(result.stdout) } satisfies AwsIdentity;
    },
    Effect.timeout("6 seconds"),
    Effect.orElseSucceed(() => UNAVAILABLE),
  );

  const loginSessions = fileSystem
    .readFileString(environment.AWS_CONFIG_FILE?.trim() || path.join(home, ".aws", "config"))
    .pipe(
      Effect.map(parseLoginSessions),
      Effect.orElseSucceed((): ReadonlyArray<LoginSession> => []),
    );

  const [identities, forgetIdentities] = yield* Effect.cachedInvalidateWithTTL(
    Effect.gen(function* () {
      const explicit = environment.AWS_PROFILE?.trim() || environment.AWS_DEFAULT_PROFILE?.trim();
      const activeProfile = explicit || "default";
      const sessions = yield* loginSessions;
      // Keys in the environment win over any profile, so then no login session is the active one.
      const activeSession = environment.AWS_ACCESS_KEY_ID
        ? undefined
        : sessions.find(({ profiles }) => profiles.includes(activeProfile));
      const [states, other] = yield* Effect.all(
        [
          Effect.forEach(sessions, ({ profiles }) => identify(profiles[0] ?? null), {
            concurrency: 4,
          }),
          activeSession === undefined ? identify(null) : Effect.succeed(UNAVAILABLE),
        ],
        { concurrency: "unbounded" },
      );
      const rows = sessions.map((session, index) => ({
        ...session,
        active: session === activeSession,
        state: (states[index] ?? UNAVAILABLE).state,
      }));
      const active = activeSession === undefined ? other : states[sessions.indexOf(activeSession)];
      return {
        ...(active ?? UNAVAILABLE),
        profile: activeSession === undefined ? (explicit ?? null) : activeProfile,
        rows,
      };
    }),
    "20 seconds",
  );

  const read = identities.pipe(
    Effect.map(({ rows, ...active }): AwsSessionStatus => ({
      ...active,
      sessions: rows.map(({ arn, ...row }) => ({
        ...row,
        user: userFromArn(arn) ?? arn,
        signInUrl: pending.get(arn)?.link ?? null,
        signInFailed: failed.has(arn),
      })),
    })),
  );

  const sessionFor = Effect.fn("AwsSession.sessionFor")(function* (profile: string) {
    const session = (yield* loginSessions).find(({ profiles }) => profiles.includes(profile));
    return yield* session === undefined
      ? Effect.fail(
          new AwsSignInError({ detail: `The AWS profile "${profile}" does not use aws login.` }),
        )
      : Effect.succeed(session);
  });

  const runLogin = Effect.fn("AwsSession.runLogin")(function* (
    arn: string,
    profile: string,
    url: PendingSignIn["url"],
  ) {
    const child = yield* spawnAws(["login", "--profile", profile]);
    let output = "";
    const readUrl = child.stdout.pipe(
      Stream.decodeText(),
      Stream.runForEach((chunk) => {
        output = (output + chunk).slice(-8192);
        const link = SIGN_IN_URL.exec(output)?.[0];
        const entry = pending.get(arn);
        if (link === undefined || entry === undefined || entry.link !== null) return Effect.void;
        entry.link = link;
        return Deferred.succeed(url, link);
      }),
    );
    const [, stderr, exitCode] = yield* Effect.all(
      [readUrl, collectUint8StreamText({ stream: child.stderr, maxBytes: 4096 }), child.exitCode],
      { concurrency: "unbounded" },
    );
    if (exitCode !== 0) {
      return yield* new AwsSignInError({
        detail: stderr.text.trim() || "aws login ended without signing in.",
      });
    }
  }, Effect.scoped);

  const signIn = Effect.fn("AwsSession.signIn")(function* ({ profile }: AwsProfileInput) {
    const { arn } = yield* sessionFor(profile);
    const running = pending.get(arn);
    if (running !== undefined) return { url: yield* Deferred.await(running.url) };

    failed.delete(arn);
    const url = yield* Deferred.make<string, AwsSignInError>();
    const started = yield* Deferred.make<void>();
    const fiber = yield* Deferred.await(started).pipe(
      Effect.andThen(runLogin(arn, profile, url)),
      Effect.timeout("10 minutes"),
      Effect.onExit((exit) =>
        Effect.gen(function* () {
          pending.delete(arn);
          if (Exit.isFailure(exit) && !Exit.hasInterrupts(exit)) failed.add(arn);
          yield* forgetIdentities;
          // Only reaches a caller still waiting: once the page is known this does nothing.
          yield* Deferred.fail(
            url,
            new AwsSignInError({ detail: "aws login ended before it gave a sign-in page." }),
          );
        }),
      ),
      Effect.ignore,
      Effect.forkIn(scope),
    );
    pending.set(arn, { url, fiber, link: null });
    yield* Deferred.succeed(started, undefined);
    return { url: yield* Deferred.await(url) };
  });

  const signOut = Effect.fn("AwsSession.signOut")(function* ({ profile }: AwsProfileInput) {
    const { arn } = yield* sessionFor(profile);
    const running = pending.get(arn);
    if (running !== undefined) {
      yield* Fiber.interrupt(running.fiber);
      return;
    }
    failed.delete(arn);
    const result = yield* runAws(["logout", "--profile", profile]).pipe(
      Effect.timeout("10 seconds"),
      Effect.mapError(
        (cause) => new AwsSignInError({ detail: "Could not run aws logout.", cause }),
      ),
      Effect.ensuring(forgetIdentities),
    );
    if (result.exitCode !== 0) {
      return yield* new AwsSignInError({
        detail: result.stderr.trim() || "aws logout did not end the session.",
      });
    }
  });

  return AwsSession.of({ read, signIn, signOut });
});

export const layer = Layer.effect(AwsSession, make);

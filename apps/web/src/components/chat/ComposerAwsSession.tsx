import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { ComposerControl } from "./ComposerControl";

/** While a sign-in waits for the browser. The server answers from its cache until it ends. */
const SIGN_IN_POLL_MS = 2_000;

export function ComposerAwsSession({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const sessionAtom = serverEnvironment.awsSession({ environmentId, input: {} });
  const result = useAtomValue(sessionAtom);
  const refresh = useAtomRefresh(sessionAtom);
  const canSignIn = useAtomValue(serverEnvironment.awsSignIn.permissionAtom(environmentId));
  const signIn = useAtomCommand(serverEnvironment.awsSignIn);
  const signOut = useAtomCommand(serverEnvironment.awsSignOut);
  const [busyUser, setBusyUser] = useState<string | null>(null);

  const status = result._tag === "Success" ? result.value : undefined;
  const state = status?.state ?? "unavailable";
  const sessions = status?.sessions ?? [];
  const activeUser = status?.user ?? sessions.find(({ active }) => active)?.user ?? null;
  const othersOpen = sessions.some((session) => !session.active && session.state === "connected");
  const waiting = sessions.some(({ signInUrl }) => signInUrl !== null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the server while the browser finishes a sign-in
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(refresh, SIGN_IN_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, refresh]);

  const run = async (command: typeof signIn | typeof signOut, user: string, profile: string) => {
    setBusyUser(user);
    await command({ environmentId, input: { profile } });
    setBusyUser(null);
    refresh();
  };

  const label =
    state === "connected"
      ? activeUser
        ? gt`AWS connected as ${{ user: activeUser }}`
        : gt`AWS connected`
      : state === "signed-out"
        ? gt`AWS signed out`
        : gt`AWS status unavailable`;

  return (
    <Popover>
      <PopoverTrigger
        render={<ComposerControl size="xs" />}
        aria-label={label}
        data-aws-session={state}
      >
        <span
          aria-hidden="true"
          className="relative pb-0.5 font-semibold tracking-tight after:absolute after:inset-x-0 after:bottom-0 after:h-1 after:rounded-b-full after:border-b-2 after:border-warning"
        >
          aws
        </span>
        {activeUser && (
          <span aria-hidden="true" className="hidden max-w-40 truncate sm:inline">
            {activeUser}
          </span>
        )}
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-muted-foreground data-[connected=true]:bg-success"
          data-connected={state === "connected"}
        />
        {othersOpen && (
          <span
            aria-hidden="true"
            data-aws-other-session
            className="size-1.5 rounded-full bg-warning"
          />
        )}
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="sm">
        <PopoverTitle>{label}</PopoverTitle>
        <p className="text-sm text-muted-foreground">
          {state === "unavailable"
            ? gt`The AWS CLI could not verify the session.`
            : status?.profile
              ? gt`AWS profile: ${{ profile: status.profile }}`
              : gt`No explicit AWS profile`}
        </p>
        {sessions.length > 0 && (
          <ul className="mt-2 divide-y divide-border">
            {sessions.map((session) => {
              const profile = session.profiles[0] ?? "";
              const busy = busyUser === session.user;
              const connected = session.state === "connected";
              return (
                <li
                  key={`${session.user}:${profile}`}
                  className="py-2"
                  data-aws-user={session.user}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-sm">
                        <span
                          aria-hidden="true"
                          className="size-1.5 shrink-0 rounded-full bg-muted-foreground data-[state=active]:bg-success data-[state=open]:bg-warning"
                          data-state={connected ? (session.active ? "active" : "open") : "closed"}
                        />
                        <span className="min-w-0 wrap-anywhere font-medium">{session.user}</span>
                        {session.active && (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {gt({ context: "AWS session the CLI uses by default" })`In use`}
                          </span>
                        )}
                      </p>
                      <p className="wrap-anywhere text-xs text-muted-foreground">
                        {session.profiles.join(", ")}
                        {" · "}
                        {connected
                          ? gt`Session open`
                          : session.state === "signed-out"
                            ? gt`Session closed`
                            : gt`Session not verified`}
                      </p>
                    </div>
                    {canSignIn && (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            connected || session.signInUrl !== null ? signOut : signIn,
                            session.user,
                            profile,
                          )
                        }
                      >
                        {session.signInUrl !== null
                          ? gt`Cancel`
                          : connected
                            ? gt`Sign out`
                            : gt`Sign in`}
                      </Button>
                    )}
                  </div>
                  {session.signInUrl !== null && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {gt`Choose ${{ user: session.user }} in the browser.`}{" "}
                      <a
                        href={session.signInUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-sm underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        {gt`Open the sign-in page`}
                      </a>
                    </p>
                  )}
                  {session.signInFailed && (
                    <p role="alert" className="mt-1 text-xs text-destructive-foreground">
                      {gt`The sign-in did not finish. Check that you chose ${{ user: session.user }} in the browser.`}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {othersOpen && (
          <p className="mt-1 text-xs text-warning-foreground">
            {gt`Agents can also use the other open sessions. Sign out of the ones you do not need.`}
          </p>
        )}
      </PopoverPopup>
    </Popover>
  );
}

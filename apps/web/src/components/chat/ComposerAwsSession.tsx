import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { serverEnvironment } from "../../state/server";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { ComposerControl } from "./ComposerControl";

export function ComposerAwsSession({
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}) {
  const gt = useGT();
  const result = useAtomValue(
    serverEnvironment.claudeAwsSession({ environmentId, input: { threadId } }),
  );
  const status = result._tag === "Success" ? result.value : null;
  if (!status) return null;

  const shortLabel =
    status.state === "connected"
      ? gt`Connected`
      : status.state === "signed-out"
        ? gt`Signed out`
        : gt`Unavailable`;
  const label =
    status.state === "connected"
      ? gt`AWS connected`
      : status.state === "signed-out"
        ? gt`AWS signed out`
        : gt`AWS status unavailable`;

  return (
    <Popover>
      <PopoverTrigger
        render={<ComposerControl size="xs" />}
        aria-label={label}
        data-aws-session={status.state}
      >
        <span
          aria-hidden="true"
          className="relative pb-0.5 font-semibold tracking-tight after:absolute after:inset-x-0 after:bottom-0 after:h-1 after:rounded-b-full after:border-b-2 after:border-warning"
        >
          aws
        </span>
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-muted-foreground data-[connected=true]:bg-success"
          data-connected={status.state === "connected"}
        />
        <span className="hidden sm:inline">{shortLabel}</span>
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="sm">
        <PopoverTitle>{label}</PopoverTitle>
        <p className="text-sm text-muted-foreground">
          {status.state === "connected"
            ? status.profile
              ? gt`AWS profile: ${{ profile: status.profile }}`
              : gt`No explicit AWS profile`
            : status.state === "signed-out"
              ? gt`Sign in using the AWS CLI on this environment.`
              : gt`The AWS CLI could not verify the session.`}
        </p>
      </PopoverPopup>
    </Popover>
  );
}

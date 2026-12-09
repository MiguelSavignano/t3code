import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { serverEnvironment } from "../../state/server";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { ComposerControl } from "./ComposerControl";

export function ComposerAwsSession({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const result = useAtomValue(serverEnvironment.awsSession({ environmentId, input: {} }));
  const status = result._tag === "Success" ? result.value : undefined;
  const state = status?.state ?? "unavailable";
  const label =
    state === "connected"
      ? gt`AWS connected`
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
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-muted-foreground data-[connected=true]:bg-success"
          data-connected={state === "connected"}
        />
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" width="sm">
        <PopoverTitle>{label}</PopoverTitle>
        <p className="text-sm text-muted-foreground">
          {state === "connected"
            ? status?.profile
              ? gt`AWS profile: ${{ profile: status?.profile }}`
              : gt`No explicit AWS profile`
            : state === "signed-out"
              ? gt`Sign in using the AWS CLI on this environment.`
              : gt`The AWS CLI could not verify the session.`}
        </p>
        {state === "signed-out" && (
          <a
            href="https://console.aws.amazon.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-block rounded-sm text-sm underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {gt`Sign in to AWS`}
          </a>
        )}
      </PopoverPopup>
    </Popover>
  );
}

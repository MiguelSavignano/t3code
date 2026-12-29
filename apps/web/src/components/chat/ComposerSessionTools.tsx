import { useAtomValue } from "@effect/atom-react";
import type { OrchestrationSessionToolHistory, ScopedThreadRef } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import { BookOpenIcon, PlugIcon } from "lucide-react";

import { orchestrationEnvironment } from "../../state/orchestration";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { ComposerControl } from "./ComposerControl";

const EMPTY_HISTORY: OrchestrationSessionToolHistory = { skills: [], calls: [] };
const DRAFT_HISTORY = Atom.make(AsyncResult.success(EMPTY_HISTORY));

export function ComposerSessionTools({ thread }: { thread: ScopedThreadRef | null }) {
  const gt = useGT();
  const locale = useLocale();
  const history = useAtomValue(
    thread
      ? orchestrationEnvironment.sessionToolHistory({
          environmentId: thread.environmentId,
          input: { threadId: thread.threadId },
        })
      : DRAFT_HISTORY,
  );
  const { skills, calls } = AsyncResult.isSuccess(history) ? history.value : EMPTY_HISTORY;
  const latestSkill = skills[0]?.name;
  const latestCall = calls[0];
  const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  const formatTime = (at: string) => {
    const time = new Date(at);
    return Number.isNaN(time.getTime()) ? at : clock.format(time);
  };
  const servers = new Set(calls.map(({ server }) => server.toLowerCase())).size;

  return (
    <>
      <Popover>
        <PopoverTrigger
          render={<ComposerControl size="xs" />}
          aria-label={gt`Session skills`}
          title={latestSkill}
        >
          <BookOpenIcon aria-hidden="true" />
          <span className="hidden max-w-24 truncate sm:inline">{latestSkill ?? gt`Skills`}</span>
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" width="sm">
          <PopoverTitle>
            {gt`Loaded skills`} · {skills.length}
          </PopoverTitle>
          {skills.length > 0 ? (
            <ul className="max-h-64 divide-y divide-border overflow-y-auto">
              {skills.map(({ name, at }) => (
                <li key={name} className="flex items-baseline justify-between gap-2 py-2">
                  <code className="min-w-0 wrap-anywhere text-xs">{name}</code>
                  <time className="shrink-0 text-xs text-muted-foreground" dateTime={at}>
                    {formatTime(at)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              {AsyncResult.isFailure(history)
                ? gt`Session activity is unavailable.`
                : gt`No skills recorded in this session.`}
            </p>
          )}
        </PopoverPopup>
      </Popover>
      <Popover>
        <PopoverTrigger
          render={<ComposerControl size="xs" />}
          aria-label={gt`Session MCP calls`}
          title={latestCall ? `${latestCall.label} · ${latestCall.tool}` : undefined}
        >
          <PlugIcon aria-hidden="true" />
          <span className="hidden max-w-24 truncate sm:inline">{latestCall?.label ?? "MCP"}</span>
          {latestCall ? (
            <span className="hidden max-w-24 truncate text-muted-foreground 2xl:inline">
              · {latestCall.tool}
            </span>
          ) : null}
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" width="md">
          <PopoverTitle>
            {gt`MCP calls`} · {calls.length}
          </PopoverTitle>
          {calls.length > 0 ? (
            <>
              <p className="text-xs text-muted-foreground">
                {gt`Servers used`} · {servers}
              </p>
              <ul className="max-h-64 divide-y divide-border overflow-y-auto">
                {calls.map(({ id, at, label, tool }) => (
                  <li key={id} className="flex items-baseline justify-between gap-2 py-2">
                    <div className="min-w-0 wrap-anywhere">
                      <div className="text-xs text-muted-foreground">{label}</div>
                      <code className="text-xs">{tool}</code>
                    </div>
                    <time className="shrink-0 text-xs text-muted-foreground" dateTime={at}>
                      {formatTime(at)}
                    </time>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {AsyncResult.isFailure(history)
                ? gt`Session activity is unavailable.`
                : gt`No MCP calls recorded in this session.`}
            </p>
          )}
        </PopoverPopup>
      </Popover>
    </>
  );
}

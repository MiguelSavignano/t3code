import { assert, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { readSessionToolHistory } from "./SessionToolHistory.ts";

it.effect("uses persisted tool activity from this thread without duplicating skills or calls", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const threadId = ThreadId.make("thread:activity");
    const rows = [
      { id: "claude-skill", toolName: "Skill", input: { skill: "review" } },
      { id: "codex-read", input: "cat /home/user/.agents/skills/review/SKILL.md" },
      { id: "codex-parsed", input: "shell wrapper", loadedSkillNames: ["test-t3-app"] },
      { id: "failed-read", input: "cat /skills/other/SKILL.md", status: "failed" },
      { id: "not-a-read", input: "echo /skills/misleading/SKILL.md" },
      { id: "old-mcp", toolName: "mcp__github__list_pull_requests", input: {} },
      {
        id: "current-mcp",
        toolName: "github.list_pull_requests",
        mcpTool: { server: "github", tool: "list_pull_requests" },
        input: {},
        status: "failed",
      },
      {
        id: "declined",
        toolName: "mcp__github__create_issue",
        input: {},
        toolNonExecutionKind: "declined",
      },
      { id: "other-thread", toolName: "mcp__notion__search", input: {} },
    ];
    for (const [index, row] of rows.entries()) {
      const at = `2026-01-01T10:${String(index).padStart(2, "0")}:00.000Z`;
      yield* sql`
        INSERT INTO orchestration_v2_projection_turn_items ${sql.insert({
          turn_item_id: row.id,
          thread_id: row.id === "other-thread" ? "thread:other" : threadId,
          ordinal: index,
          type: row.toolName ? "dynamic_tool" : "command_execution",
          status: row.status ?? "completed",
          updated_at: at,
          payload_json: JSON.stringify({ ...row, startedAt: at }),
        })}
      `;
    }

    const history = yield* readSessionToolHistory(threadId);
    assert.deepEqual(history.skills, [
      { name: "test-t3-app", at: "2026-01-01T10:02:00.000Z" },
      { name: "review", at: "2026-01-01T10:01:00.000Z" },
    ]);
    assert.deepEqual(
      history.calls.map(({ id, server, tool }) => [id, server, tool]),
      [
        ["current-mcp", "github", "list_pull_requests"],
        ["old-mcp", "github", "list_pull_requests"],
      ],
    );
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

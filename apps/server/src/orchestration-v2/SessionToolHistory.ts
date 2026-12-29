import type { OrchestrationSessionToolHistory, ThreadId } from "@t3tools/contracts";
import { claudeSkillInvocation, skillNameFromReadPath } from "@t3tools/shared/toolActivity";
import { resolveT3McpToolDefinition } from "@t3tools/shared/t3McpToolPresentation";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

interface SessionToolRow {
  readonly id: string;
  readonly status: string;
  readonly at: string;
  readonly toolName: string | null;
  readonly skill: string | null;
  readonly loadedSkillNames: string | null;
  readonly mcpServer: string | null;
  readonly mcpTool: string | null;
  readonly path: string | null;
  readonly command: string | null;
  readonly sourceKey: string | null;
  readonly sourceName: string | null;
}

function skillReads(row: SessionToolRow): ReadonlyArray<string> {
  if (row.status !== "completed") return [];
  if (row.loadedSkillNames) return JSON.parse(row.loadedSkillNames) as ReadonlyArray<string>;
  const invocation = claudeSkillInvocation(row.toolName, { skill: row.skill });
  if (invocation) return [invocation.name];
  if (row.toolName === "Read" || row.toolName === "read" || row.toolName === "read_file") {
    const name = skillNameFromReadPath(row.path);
    return name ? [name] : [];
  }
  if (!row.command) return [];
  return [
    ...row.command.matchAll(
      /(?:^|[;&|\n]|\s-l?c\s+['"])\s*(?:cat|sed|head|tail|bat)\b([^;&|\n]*)/gu,
    ),
  ].flatMap((read) =>
    [...(read[1] ?? "").matchAll(/(?:^|[\s'"])([^\s'";|&]+\/SKILL\.md)(?=$|[\s'"])/gu)].flatMap(
      (match) => {
        const name = skillNameFromReadPath(match[1] ?? null);
        return name ? [name] : [];
      },
    ),
  );
}

function mcpCall(row: SessionToolRow) {
  if (row.mcpServer && row.mcpTool) {
    return { server: row.mcpServer, label: row.sourceName ?? row.mcpServer, tool: row.mcpTool };
  }
  const name = row.toolName;
  if (!name) return undefined;
  const qualified = /^mcp__(.+?)__(.+)$/iu.exec(name);
  if (qualified?.[1] && qualified[2]) {
    const server = qualified[1];
    return { server, label: row.sourceName ?? server, tool: qualified[2] };
  }
  const dot = name.lastIndexOf(".");
  const source = row.sourceKey?.startsWith("mcp:") ? row.sourceKey.slice(4) : undefined;
  if (!source && !resolveT3McpToolDefinition(name)) return undefined;
  const server = dot > 0 ? name.slice(0, dot) : (source ?? "t3");
  return { server, label: row.sourceName ?? server, tool: dot > 0 ? name.slice(dot + 1) : name };
}

export const readSessionToolHistory = Effect.fn("SessionToolHistory.read")(function* (
  threadId: ThreadId,
) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<SessionToolRow>`
    SELECT turn_item_id AS id, status,
      COALESCE(json_extract(payload_json, '$.startedAt'), updated_at) AS at,
      json_extract(payload_json, '$.toolName') AS toolName,
      json_extract(payload_json, '$.input.skill') AS skill,
      json_extract(payload_json, '$.loadedSkillNames') AS loadedSkillNames,
      json_extract(payload_json, '$.mcpTool.server') AS mcpServer,
      json_extract(payload_json, '$.mcpTool.tool') AS mcpTool,
      COALESCE(
        json_extract(payload_json, '$.input.file_path'),
        json_extract(payload_json, '$.input.path'),
        json_extract(payload_json, '$.input.filePath')
      ) AS path,
      CASE WHEN type = 'command_execution' THEN json_extract(payload_json, '$.input') END AS command,
      json_extract(payload_json, '$.toolSource.key') AS sourceKey,
      json_extract(payload_json, '$.toolSource.name') AS sourceName
    FROM orchestration_v2_projection_turn_items
    WHERE thread_id = ${threadId}
      AND json_extract(payload_json, '$.toolNonExecutionKind') IS NULL
      AND (
        (type = 'dynamic_tool' AND status NOT IN ('idle', 'pending', 'waiting'))
        OR (type = 'command_execution' AND status = 'completed'
          AND (json_extract(payload_json, '$.loadedSkillNames') IS NOT NULL
            OR instr(json_extract(payload_json, '$.input'), 'SKILL.md') > 0))
      )
    ORDER BY at DESC, ordinal DESC, turn_item_id DESC
  `;

  const skills = new Map<string, OrchestrationSessionToolHistory["skills"][number]>();
  const calls: Array<OrchestrationSessionToolHistory["calls"][number]> = [];
  for (const row of rows) {
    for (const name of skillReads(row)) {
      if (!skills.has(name)) skills.set(name, { name, at: row.at });
    }
    const call = mcpCall(row);
    if (call) calls.push({ id: row.id, at: row.at, ...call });
  }
  return { skills: [...skills.values()], calls } satisfies OrchestrationSessionToolHistory;
});

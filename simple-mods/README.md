# Maintaining T3-simple-mods

After the repository rename, enable Actions and run **T3-simple-mods Linux** on main with a new stable version such as `1.0.0`. Alternatively push a fresh stable tag such as `v1.0.1` on a reviewed commit. Use one method per release. The upstream release workflow is restricted to its own repository.

The workflow builds Linux x64 only. It sets the desktop product name, icon and GitHub feed in the build workspace. It checks the embedded repository and builder digest before publishing the versionless AppImage with its matching manifest. A failed draft upload stays unpublished. Inspect the draft before retrying. Never reuse a published version or replace a published binary alone.

## Merging upstream

Merge upstream on a branch first. Keep both integration points small.

- Web controls enter through `ComposerSimpleMods.tsx` in the chat composer. Each child owns its own state and rendering boundary. Preserve the environment and thread scope.
- Server handlers live in `apps/server/src/simple-mods/handlers.ts`. AWS CLI logic stays in `provider/AwsSession.ts`, and the history query stays in `orchestration-v2/SessionToolHistory.ts`. Recheck projection columns if the schema changes.
- Keep RPC schemas, authorization, instrumentation, client atoms and translations in sync. Never resolve a conflict by skipping authorization or the deleted-thread check.

Run the workflow's tests and type checks after merging. Test the first two builds with a disposable profile. Confirm the old build offers the new version, restart it, and verify that a test thread survives and the shortcut still works. Check AWS with no CLI and with multiple profiles. Check Skills and MCP on a saved thread and a new draft.

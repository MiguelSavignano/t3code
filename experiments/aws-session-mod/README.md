# AWS session indicator for the T3 Code fork

1. Run this fork on the environment where Claude Code and the AWS CLI are installed.
2. Open **Settings → Providers → Claude Code** and add `--plugin-dir /absolute/path/to/experiments/aws-session-mod` to **Launch arguments**.
3. Start a Claude turn. The AWS button appears next to the model picker after the first check. Click it for the profile details.

The mod uses Claude Code's `session.start` function hook and sends the result through `$.ui.status`. It checks the active AWS CLI credential chain with STS, refreshes once a minute while the Claude process is running, and sends only the status and explicit profile name. The fork discards the status after 90 seconds without an update.

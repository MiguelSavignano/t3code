async function checkSession($) {
  try {
    const identity = await $.process.run(
      [
        "aws",
        "sts",
        "get-caller-identity",
        "--query",
        "Account",
        "--output",
        "text",
        "--no-cli-pager",
      ],
      { timeoutMs: 4000 },
    );
    if (identity.exitCode !== 0) {
      const signedOut =
        /unable to locate credentials|expiredtoken|invalidclienttokenid|unrecognizedclientexception|error loading sso token|token has expired|invalidgrant|invalid_grant|no credentials/i.test(
          identity.stderr,
        );
      return { state: signedOut ? "signed-out" : "unavailable", profile: null };
    }
    const config = await $.process.run(["aws", "configure", "list", "--no-cli-pager"], {
      timeoutMs: 3000,
    });
    const profile = /^\s*profile\s*:\s*(.*?)\s*:/m.exec(config.stdout)?.[1];
    return { state: "connected", profile: profile && profile !== "<not set>" ? profile : null };
  } catch {
    return { state: "unavailable", profile: null };
  }
}

export function register(on) {
  on("session.start", async ($, event, next) => {
    const result = await next(event);
    const refresh = async () => {
      const status = await checkSession($);
      await $.ui.status(JSON.stringify(status));
    };
    await refresh();
    $.clock.every(60_000, () => void refresh().catch(() => {}));
    return result;
  });
}

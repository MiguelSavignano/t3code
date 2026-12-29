import { type AwsSessionStatus, EnvironmentId } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  signIn: vi.fn(),
  signOut: vi.fn(),
  session: null as unknown,
  permission: null as unknown,
}));

vi.mock("../../state/server", () => ({
  serverEnvironment: {
    awsSession: () => state.session,
    awsSignIn: { name: "signIn", permissionAtom: () => state.permission },
    awsSignOut: { name: "signOut" },
  },
}));
vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: ({ name }: { name: "signIn" | "signOut" }) => state[name],
}));

import { ComposerAwsSession } from "./ComposerAwsSession";

const environmentId = EnvironmentId.make("local");
type Session = AwsSessionStatus["sessions"][number];

function setup(admin: Partial<Session>, canSignIn = true) {
  state.signIn.mockReset().mockResolvedValue(AsyncResult.success({ url: "" }));
  state.signOut.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  const status: AwsSessionStatus = {
    state: "connected",
    user: "reader",
    profile: "default",
    sessions: [
      {
        user: "reader",
        profiles: ["default", "reader"],
        active: true,
        state: "connected",
        signInUrl: null,
        signInFailed: false,
      },
      {
        user: "admin",
        profiles: ["admin"],
        active: false,
        state: "signed-out",
        signInUrl: null,
        signInFailed: false,
        ...admin,
      },
    ],
  };
  state.session = Atom.make(AsyncResult.success(status));
  state.permission = Atom.make(canSignIn);
}

it("shows the user in use and signs another profile in", async () => {
  setup({});
  await using screen = await render(<ComposerAwsSession environmentId={environmentId} />);
  const trigger = screen.getByRole("button", { name: "AWS connected as reader" });
  await expect.element(trigger).toHaveTextContent("awsreader");
  await trigger.click();
  await expect.element(page.getByText("In use")).toBeVisible();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect(state.signIn).toHaveBeenCalledWith({ environmentId, input: { profile: "admin" } });
});

it("warns while another session is open and signs it out", async () => {
  setup({ state: "connected" });
  await using screen = await render(<ComposerAwsSession environmentId={environmentId} />);
  await screen.getByRole("button", { name: "AWS connected as reader" }).click();
  await expect.element(page.getByText(/Agents can also use the other open sessions/)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).nth(1).click();
  expect(state.signOut).toHaveBeenCalledWith({ environmentId, input: { profile: "admin" } });
});

it("links the page of a waiting sign-in and can cancel it", async () => {
  setup({ signInUrl: "https://signin.aws.amazon.com/v1/authorize?state=abc" });
  await using screen = await render(<ComposerAwsSession environmentId={environmentId} />);
  await screen.getByRole("button", { name: "AWS connected as reader" }).click();
  await expect
    .element(page.getByRole("link", { name: "Open the sign-in page" }))
    .toHaveAttribute("href", "https://signin.aws.amazon.com/v1/authorize?state=abc");
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(state.signOut).toHaveBeenCalledWith({ environmentId, input: { profile: "admin" } });
});

it("shows sessions without actions to a client that may not sign in", async () => {
  setup({}, false);
  await using screen = await render(<ComposerAwsSession environmentId={environmentId} />);
  await screen.getByRole("button", { name: "AWS connected as reader" }).click();
  await expect.element(page.getByText("In use")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Sign in" })).not.toBeInTheDocument();
});

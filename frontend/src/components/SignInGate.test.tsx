import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SignInGate } from "@/components/SignInGate";

describe("SignInGate", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("shows the sign-in form before the board", async () => {
    render(<SignInGate />);

    expect(
      await screen.findByRole("heading", { name: "Sign in to your board" })
    ).toBeInTheDocument();
    expect(screen.queryByTestId("column-col-backlog")).not.toBeInTheDocument();
  });

  it("rejects incorrect credentials without opening the board", async () => {
    const user = userEvent.setup();
    render(<SignInGate />);

    await user.type(await screen.findByLabelText("Username"), "wrong");
    await user.type(screen.getByLabelText("Password"), "password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Incorrect username or password."
    );
    expect(screen.queryByTestId("column-col-backlog")).not.toBeInTheDocument();
    expect(sessionStorage.length).toBe(0);
  });

  it("restores the session after remount and clears it on sign-out", async () => {
    const user = userEvent.setup();
    const firstRender = render(<SignInGate />);

    await user.type(await screen.findByLabelText("Username"), "user");
    await user.type(screen.getByLabelText("Password"), "password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByRole("button", { name: "Sign out" })
    ).toBeInTheDocument();
    expect(sessionStorage.getItem("pm-kanban-authenticated")).toBe("true");

    firstRender.unmount();
    render(<SignInGate />);

    const signOutButton = await screen.findByRole("button", {
      name: "Sign out",
    });
    await user.click(signOutButton);

    expect(
      await screen.findByRole("heading", { name: "Sign in to your board" })
    ).toBeInTheDocument();
    expect(sessionStorage.getItem("pm-kanban-authenticated")).toBeNull();
    expect(screen.queryByTestId("column-col-backlog")).not.toBeInTheDocument();
  });

  it("keeps board changes after signing out and in again", async () => {
    const user = userEvent.setup();
    render(<SignInGate />);

    await user.type(await screen.findByLabelText("Username"), "user");
    await user.type(screen.getByLabelText("Password"), "password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    const backlogTitle = screen.getAllByLabelText("Column title")[0];
    await user.clear(backlogTitle);
    await user.type(backlogTitle, "Updated Backlog");
    await user.click(await screen.findByRole("button", { name: "Sign out" }));

    await user.type(await screen.findByLabelText("Username"), "user");
    await user.type(screen.getByLabelText("Password"), "password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByDisplayValue("Updated Backlog")
    ).toBeInTheDocument();
  });
});

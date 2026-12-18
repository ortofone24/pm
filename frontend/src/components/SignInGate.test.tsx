import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SignInGate } from "@/components/SignInGate";
import * as api from "@/lib/api";
import { initialData, type BoardData } from "@/lib/kanban";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    login: vi.fn(),
    logout: vi.fn(),
    getBoard: vi.fn(),
    saveBoard: vi.fn(),
    importBoard: vi.fn(),
    listBoards: vi.fn(),
  };
});

describe("SignInGate", () => {
  let saved: BoardData;
  let revision: number;

  beforeEach(() => {
    sessionStorage.clear();
    vi.resetAllMocks();
    saved = structuredClone(initialData);
    revision = 0;
    vi.mocked(api.login).mockResolvedValue("server-token");
    vi.mocked(api.logout).mockResolvedValue();
    vi.mocked(api.listBoards).mockResolvedValue([{ id: 1, name: "My board" }]);
    vi.mocked(api.getBoard).mockImplementation(async () => ({
      board: structuredClone(saved),
      import_available: false,
      revision,
    }));
    vi.mocked(api.saveBoard).mockImplementation(async (_, board) => {
      saved = structuredClone(board);
      revision += 1;
      return { board: saved, import_available: false, revision };
    });
  });

  const signIn = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(await screen.findByLabelText("Username"), "user");
    await user.type(screen.getByLabelText("Password"), "password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("button", { name: "Sign out" });
  };

  it("shows sign-in before the board and rejects incorrect credentials", async () => {
    const user = userEvent.setup();
    vi.mocked(api.login).mockRejectedValue(new api.ApiError("Invalid credentials", 401));
    render(<SignInGate />);

    expect(await screen.findByRole("heading", { name: "Sign in to your board" })).toBeInTheDocument();
    expect(screen.queryByTestId("column-col-backlog")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Username"), "wrong");
    await user.type(screen.getByLabelText("Password"), "password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect username or password.");
    expect(sessionStorage.getItem("pm-kanban-token")).toBeNull();
  });

  it("restores a server session and clears it on sign-out", async () => {
    const user = userEvent.setup();
    const firstRender = render(<SignInGate />);
    await signIn(user);
    expect(sessionStorage.getItem("pm-kanban-token")).toBe("server-token");

    firstRender.unmount();
    render(<SignInGate />);
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in to your board" })).toBeInTheDocument();
    expect(sessionStorage.getItem("pm-kanban-token")).toBeNull();
    expect(api.logout).toHaveBeenCalledWith("server-token");
  });

  it("loads saved board changes after signing out and in", async () => {
    const user = userEvent.setup();
    render(<SignInGate />);
    await signIn(user);
    const backlog = screen.getAllByLabelText("Column title")[0];
    await user.clear(backlog);
    await user.type(backlog, "Updated Backlog");
    await waitFor(() => expect(saved.columns[0].title).toBe("Updated Backlog"));
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await signIn(user);
    expect(screen.getAllByLabelText("Column title")[0]).toHaveValue("Updated Backlog");
  });

  it("imports a legacy board once and preserves it when import fails", async () => {
    const user = userEvent.setup();
    const legacy = structuredClone(initialData);
    legacy.columns[0].title = "Legacy board";
    sessionStorage.setItem("pm-kanban-board-v1", JSON.stringify(legacy));
    vi.mocked(api.getBoard).mockResolvedValue({ board: initialData, import_available: true, revision: 0 });
    vi.mocked(api.importBoard).mockRejectedValueOnce(new Error("Import failed"));
    render(<SignInGate />);
    await user.type(screen.getByLabelText("Username"), "user");
    await user.type(screen.getByLabelText("Password"), "password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Import failed");
    expect(sessionStorage.getItem("pm-kanban-board-v1")).toBe(JSON.stringify(legacy));
    await user.click(screen.getByRole("button", { name: "Use server board instead" }));
    expect(screen.getAllByLabelText("Column title")[0]).toHaveValue("Backlog");
    expect(sessionStorage.getItem("pm-kanban-board-v1")).toBe(JSON.stringify(legacy));
  });

  it("imports legacy tab data into an unmodified server board", async () => {
    const user = userEvent.setup();
    const legacy = structuredClone(initialData);
    legacy.columns[0].title = "Legacy board";
    sessionStorage.setItem("pm-kanban-board-v1", JSON.stringify(legacy));
    vi.mocked(api.getBoard).mockResolvedValue({ board: initialData, import_available: true, revision: 0 });
    vi.mocked(api.importBoard).mockResolvedValue({ board: legacy, import_available: false, revision: 1 });
    render(<SignInGate />);
    await signIn(user);
    expect(screen.getAllByLabelText("Column title")[0]).toHaveValue("Legacy board");
    expect(api.importBoard).toHaveBeenCalledWith("server-token", legacy, 1);
    expect(sessionStorage.getItem("pm-kanban-board-v1")).toBeNull();
  });

  it("does not overwrite a changed server board with legacy data", async () => {
    const user = userEvent.setup();
    const legacy = structuredClone(initialData);
    legacy.columns[0].title = "Old tab data";
    sessionStorage.setItem("pm-kanban-board-v1", JSON.stringify(legacy));
    render(<SignInGate />);
    await signIn(user);
    expect(api.importBoard).not.toHaveBeenCalled();
    expect(screen.getByText(/old tab data was not imported/)).toBeInTheDocument();
    expect(sessionStorage.getItem("pm-kanban-board-v1")).toBe(JSON.stringify(legacy));
    expect(screen.getAllByLabelText("Column title")[0]).toHaveValue("Backlog");
  });

  it("keeps changes visible and retries a failed save", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveBoard).mockRejectedValueOnce(new Error("Server unavailable"));
    render(<SignInGate />);
    await signIn(user);
    const backlog = screen.getAllByLabelText("Column title")[0];
    await user.clear(backlog);
    expect(await screen.findByRole("alert")).toHaveTextContent("Server unavailable");
    await user.type(backlog, "Retry title");
    expect(backlog).toHaveValue("Retry title");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Retry save" }));
    await waitFor(() => expect(saved.columns[0].title).toBe("Retry title"));
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });

  it("saves the latest edit after an earlier request finishes", async () => {
    const user = userEvent.setup();
    let finishFirst: (() => void) | undefined;
    vi.mocked(api.saveBoard).mockImplementationOnce(
      (_, board) => new Promise((resolve) => {
        finishFirst = () => resolve({ board, import_available: false, revision: 1 });
      })
    );
    render(<SignInGate />);
    await signIn(user);
    const backlog = screen.getAllByLabelText("Column title")[0];
    await user.clear(backlog);
    await user.type(backlog, "Latest title");
    expect(api.saveBoard).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDisabled();
    finishFirst?.();
    await waitFor(() => expect(saved.columns[0].title).toBe("Latest title"));
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });

  it("reauthenticates and retries unsaved changes after a session expires", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveBoard).mockRejectedValueOnce(new api.ApiError("Authentication required.", 401));
    vi.mocked(api.login).mockResolvedValueOnce("server-token").mockResolvedValueOnce("new-token");
    render(<SignInGate />);
    await signIn(user);
    const backlog = screen.getAllByLabelText("Column title")[0];
    await user.clear(backlog);
    expect(await screen.findByText(/Changes are not saved/)).toBeInTheDocument();
    await user.type(backlog, "Recovered title");
    await user.type(screen.getByLabelText("Username"), "user");
    await user.type(screen.getByLabelText("Password"), "password");
    await user.click(screen.getByRole("button", { name: "Sign in and retry" }));
    await waitFor(() => expect(saved.columns[0].title).toBe("Recovered title"));
    expect(sessionStorage.getItem("pm-kanban-token")).toBe("new-token");
  });

  it("offers to reload the board after a revision conflict", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveBoard).mockRejectedValueOnce(
      new api.ApiError("The board was changed elsewhere. Reload it and retry.", 409)
    );
    render(<SignInGate />);
    await signIn(user);
    saved.columns[0].title = "Changed in another tab";
    const backlog = screen.getAllByLabelText("Column title")[0];
    await user.clear(backlog);
    expect(await screen.findByRole("alert")).toHaveTextContent("changed elsewhere");
    expect(screen.queryByRole("button", { name: "Retry save" })).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Discard my changes and reload the board" })
    );
    expect(screen.getAllByLabelText("Column title")[0]).toHaveValue(
      "Changed in another tab"
    );
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });
});

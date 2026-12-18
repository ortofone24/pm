import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SignInGate } from "@/components/SignInGate";
import * as api from "@/lib/api";
import { initialData } from "@/lib/kanban";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api")>(),
  register: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  listBoards: vi.fn(),
  createBoard: vi.fn(),
  renameBoard: vi.fn(),
  deleteBoard: vi.fn(),
  changePassword: vi.fn(),
  getBoard: vi.fn(),
  saveBoard: vi.fn(),
}));

beforeEach(() => {
  sessionStorage.clear();
  vi.resetAllMocks();
  vi.mocked(api.register).mockResolvedValue("token");
  vi.mocked(api.login).mockResolvedValue("token");
  vi.mocked(api.logout).mockResolvedValue();
  vi.mocked(api.listBoards).mockResolvedValue([{ id: 1, name: "My board" }]);
  vi.mocked(api.getBoard).mockImplementation(async (_, id) => {
    const board = structuredClone(initialData);
    board.columns[0].title = id === 2 ? "Second backlog" : "First backlog";
    return { board, import_available: false, revision: 0 };
  });
  vi.mocked(api.createBoard).mockResolvedValue({ id: 2, name: "Project B" });
  vi.mocked(api.renameBoard).mockResolvedValue();
  vi.mocked(api.deleteBoard).mockResolvedValue();
  vi.mocked(api.changePassword).mockResolvedValue();
});

const expectBacklog = async (title: string) => {
  await waitFor(() => expect(screen.getAllByLabelText("Column title")[0]).toHaveValue(title));
};

it("registers an account and manages separate boards", async () => {
  const user = userEvent.setup();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<SignInGate />);
  await user.click(screen.getByRole("button", { name: "Create an account" }));
  await user.type(screen.getByLabelText("Username"), "alice");
  await user.type(screen.getByLabelText("Password"), "password123");
  await user.click(screen.getByRole("button", { name: "Create account" }));
  expect(api.register).toHaveBeenCalledWith("alice", "password123");
  await expectBacklog("First backlog");
  await user.type(screen.getByLabelText("Board name"), "Project B");
  await user.click(screen.getByRole("button", { name: "Create board" }));
  await expectBacklog("Second backlog");
  expect(api.createBoard).toHaveBeenCalledWith("token", "Project B");
  await user.type(screen.getByLabelText("Board name"), "Renamed");
  await user.click(screen.getByRole("button", { name: "Rename board" }));
  await waitFor(() => expect(api.renameBoard).toHaveBeenCalledWith("token", 2, "Renamed"));
  await screen.findByRole("option", { name: "Renamed" });
  await user.selectOptions(screen.getByLabelText("Board"), "1");
  await expectBacklog("First backlog");
  await user.selectOptions(screen.getByLabelText("Board"), "2");
  await expectBacklog("Second backlog");
  await user.click(screen.getByRole("button", { name: "Delete board" }));
  await expectBacklog("First backlog");
  expect(api.deleteBoard).toHaveBeenCalledWith("token", 2);
  expect(screen.getByRole("button", { name: "Delete board" })).toBeDisabled();
}, 15000);

it("shows password errors and reports a successful password change", async () => {
  const user = userEvent.setup();
  vi.mocked(api.changePassword).mockRejectedValueOnce(new api.ApiError("Current password is incorrect.", 401));
  render(<SignInGate />);
  await user.type(screen.getByLabelText("Username"), "alice");
  await user.type(screen.getByLabelText("Password"), "password123");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await expectBacklog("First backlog");
  await user.click(screen.getByRole("button", { name: "Change password" }));
  await user.type(screen.getByLabelText("Current password"), "password123");
  await user.type(screen.getByLabelText("New password"), "newpassword");
  await user.click(screen.getByRole("button", { name: "Save password" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Current password is incorrect.");
  await user.click(screen.getByRole("button", { name: "Save password" }));
  expect(await screen.findByText(/Password changed/)).toBeInTheDocument();
  expect(api.changePassword).toHaveBeenLastCalledWith("token", "password123", "newpassword");
});

it("prevents board switching while an edit is being saved", async () => {
  const user = userEvent.setup();
  vi.mocked(api.listBoards).mockResolvedValue([{ id: 1, name: "One" }, { id: 2, name: "Two" }]);
  let finish: (() => void) | undefined;
  vi.mocked(api.saveBoard).mockImplementationOnce((_, board) => new Promise((resolve) => {
    finish = () => resolve({ board, import_available: false, revision: 1 });
  }));
  render(<SignInGate />);
  await user.type(screen.getByLabelText("Username"), "alice");
  await user.type(screen.getByLabelText("Password"), "password123");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await expectBacklog("First backlog");
  await user.clear(screen.getAllByLabelText("Column title")[0]);
  expect(screen.getByLabelText("Board")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Delete board" })).toBeDisabled();
  finish?.();
  await waitFor(() => expect(screen.getByLabelText("Board")).toBeEnabled());
});

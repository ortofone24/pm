import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AIChatSidebar } from "@/components/AIChatSidebar";
import * as api from "@/lib/api";
import { initialData } from "@/lib/kanban";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, sendAiChat: vi.fn() };
});

describe("AIChatSidebar", () => {
  const onBusyChange = vi.fn();
  const onBoardUpdate = vi.fn();
  const onBoardConflict = vi.fn();
  const onSessionExpired = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
  });

  it("keeps conversations separate for each board", async () => {
    const user = userEvent.setup();
    const props = {
      token: "session-token", disabled: false, onBusyChange, onBoardUpdate,
      onBoardConflict, onSessionExpired,
    };
    vi.mocked(api.sendAiChat).mockResolvedValue({
      assistant_text: "First board answer", board: null, revision: null,
    });
    const first = render(<AIChatSidebar {...props} boardId={1} />);
    await user.click(screen.getByRole("button", { name: "Open AI assistant" }));
    await user.type(screen.getByLabelText("Message AI assistant"), "First board question");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("First board answer");
    first.unmount();
    render(<AIChatSidebar {...props} boardId={2} />);
    await user.click(screen.getByRole("button", { name: "Open AI assistant" }));
    expect(screen.queryByText("First board answer")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Message AI assistant")).toHaveValue("");
  });

  it("sends the question and history, displays the reply, and applies the returned board", async () => {
    const user = userEvent.setup();
    const updatedBoard = structuredClone(initialData);
    updatedBoard.columns[0].title = "AI Prioritized";
    vi.mocked(api.sendAiChat).mockResolvedValue({
      assistant_text: "I renamed the column.",
      board: updatedBoard,
      revision: 3,
    });

    render(
      <AIChatSidebar
        token="session-token"
        disabled={false}
        onBusyChange={onBusyChange}
        onBoardUpdate={onBoardUpdate}
        onBoardConflict={onBoardConflict}
        onSessionExpired={onSessionExpired}
      />
    );
    await user.click(screen.getByRole("button", { name: "Open AI assistant" }));
    await user.type(
      screen.getByLabelText("Message AI assistant"),
      "Rename the first column."
    );
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("I renamed the column.")).toBeInTheDocument();
    expect(api.sendAiChat).toHaveBeenCalledWith(
      "session-token",
      "Rename the first column.",
      [],
      undefined
    );
    expect(onBoardUpdate).toHaveBeenCalledWith(updatedBoard, 3);
    expect(screen.getByLabelText("Message AI assistant")).toHaveValue("");
    expect(onBusyChange).toHaveBeenNthCalledWith(1, true);
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it("shows request errors and keeps the unsent question", async () => {
    const user = userEvent.setup();
    vi.mocked(api.sendAiChat).mockRejectedValue(
      new api.ApiError("OpenRouter is unavailable.", 502)
    );

    render(
      <AIChatSidebar
        token="session-token"
        disabled={false}
        onBusyChange={onBusyChange}
        onBoardUpdate={onBoardUpdate}
        onBoardConflict={onBoardConflict}
        onSessionExpired={onSessionExpired}
      />
    );
    await user.click(screen.getByRole("button", { name: "Open AI assistant" }));
    const input = screen.getByLabelText("Message AI assistant");
    await user.type(input, "Keep this question on failure.");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "OpenRouter is unavailable."
    );
    expect(input).toHaveValue("Keep this question on failure.");
    expect(onBoardUpdate).not.toHaveBeenCalled();
  });

  it("reloads the board and keeps the question after a revision conflict", async () => {
    const user = userEvent.setup();
    vi.mocked(api.sendAiChat).mockRejectedValue(
      new api.ApiError("The board was changed elsewhere.", 409)
    );
    render(
      <AIChatSidebar
        token="session-token"
        disabled={false}
        onBusyChange={onBusyChange}
        onBoardUpdate={onBoardUpdate}
        onBoardConflict={onBoardConflict}
        onSessionExpired={onSessionExpired}
      />
    );
    await user.click(screen.getByRole("button", { name: "Open AI assistant" }));
    const input = screen.getByLabelText("Message AI assistant");
    await user.type(input, "Keep this request after reload.");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The current board has been reloaded"
    );
    expect(input).toHaveValue("Keep this request after reload.");
    expect(onBoardConflict).toHaveBeenCalledOnce();
  });

  it("does not submit until board changes are saved", async () => {
    const user = userEvent.setup();
    render(
      <AIChatSidebar
        token="session-token"
        disabled
        onBusyChange={onBusyChange}
        onBoardUpdate={onBoardUpdate}
        onBoardConflict={onBoardConflict}
        onSessionExpired={onSessionExpired}
      />
    );
    await user.click(screen.getByRole("button", { name: "Open AI assistant" }));
    await user.type(
      screen.getByLabelText("Message AI assistant"),
      "Summarize the board."
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "Save board changes before sending a message."
    );
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(api.sendAiChat).not.toHaveBeenCalled();
  });

  it("restores the question and conversation after reauthentication", async () => {
    const user = userEvent.setup();
    const history = [
      { role: "user" as const, content: "Earlier question." },
      { role: "assistant" as const, content: "Earlier answer." },
    ];
    sessionStorage.setItem(
      "pm-ai-chat-v1",
      JSON.stringify({ messages: history, question: "Keep this question." })
    );
    vi.mocked(api.sendAiChat)
      .mockRejectedValueOnce(new api.ApiError("Authentication required.", 401))
      .mockResolvedValueOnce({
        assistant_text: "Retry succeeded.",
        board: null,
        revision: null,
      });

    const props = {
      token: "session-token",
      disabled: false,
      onBusyChange,
      onBoardUpdate,
      onBoardConflict,
      onSessionExpired,
    };
    const firstRender = render(<AIChatSidebar {...props} />);
    await user.click(screen.getByRole("button", { name: "Open AI assistant" }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(onSessionExpired).toHaveBeenCalled();
    firstRender.unmount();

    render(<AIChatSidebar {...props} />);
    await user.click(screen.getByRole("button", { name: "Open AI assistant" }));
    expect(screen.getByText("Earlier answer.")).toBeInTheDocument();
    expect(screen.getByLabelText("Message AI assistant")).toHaveValue(
      "Keep this question."
    );
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Retry succeeded.")).toBeInTheDocument();
    expect(api.sendAiChat).toHaveBeenLastCalledWith(
      "session-token",
      "Keep this question.",
      history,
      undefined
    );
  });
});

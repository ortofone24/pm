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
  const onSessionExpired = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("sends the question and history, displays the reply, and applies the returned board", async () => {
    const user = userEvent.setup();
    const updatedBoard = structuredClone(initialData);
    updatedBoard.columns[0].title = "AI Prioritized";
    vi.mocked(api.sendAiChat).mockResolvedValue({
      assistant_text: "I renamed the column.",
      board: updatedBoard,
    });

    render(
      <AIChatSidebar
        token="session-token"
        disabled={false}
        onBusyChange={onBusyChange}
        onBoardUpdate={onBoardUpdate}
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
      []
    );
    expect(onBoardUpdate).toHaveBeenCalledWith(updatedBoard);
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

  it("does not submit until board changes are saved", async () => {
    const user = userEvent.setup();
    render(
      <AIChatSidebar
        token="session-token"
        disabled
        onBusyChange={onBusyChange}
        onBoardUpdate={onBoardUpdate}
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
});

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KanbanBoard } from "@/components/KanbanBoard";

const getFirstColumn = () => screen.getAllByTestId(/column-/i)[0];

describe("KanbanBoard", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("renders five columns", () => {
    render(<KanbanBoard />);
    expect(screen.getAllByTestId(/column-/i)).toHaveLength(5);
  });

  it("renames a column", async () => {
    render(<KanbanBoard />);
    const column = getFirstColumn();
    const input = within(column).getByLabelText("Column title");
    await userEvent.clear(input);
    await userEvent.type(input, "New Name");
    expect(input).toHaveValue("New Name");
  });

  it("adds and removes a card", async () => {
    render(<KanbanBoard />);
    const column = getFirstColumn();
    const addButton = within(column).getByRole("button", {
      name: /add a card/i,
    });
    await userEvent.click(addButton);

    const titleInput = within(column).getByPlaceholderText(/card title/i);
    await userEvent.type(titleInput, "New card");
    const detailsInput = within(column).getByPlaceholderText(/details/i);
    await userEvent.type(detailsInput, "Notes");

    await userEvent.click(within(column).getByRole("button", { name: /add card/i }));

    expect(within(column).getByText("New card")).toBeInTheDocument();

    const deleteButton = within(column).getByRole("button", {
      name: /delete new card/i,
    });
    await userEvent.click(deleteButton);

    expect(within(column).queryByText("New card")).not.toBeInTheDocument();
  });

  it("edits a card's title and details", async () => {
    const user = userEvent.setup();
    render(<KanbanBoard />);
    const card = screen.getByTestId("card-card-1");
    await user.click(within(card).getByRole("button", { name: "Edit Align roadmap themes" }));
    await user.clear(within(card).getByLabelText("Card title"));
    await user.type(within(card).getByLabelText("Card title"), "Revised task");
    await user.clear(within(card).getByLabelText("Details"));
    await user.type(within(card).getByLabelText("Details"), "Revised notes");
    await user.click(within(card).getByRole("button", { name: "Save" }));
    expect(within(card).getByText("Revised task")).toBeInTheDocument();
    expect(within(card).getByText("Revised notes")).toBeInTheDocument();
  });
});

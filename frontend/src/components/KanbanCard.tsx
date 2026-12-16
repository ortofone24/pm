import { useState, type FormEvent } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import clsx from "clsx";
import type { Card, Column } from "@/lib/kanban";

type KanbanCardProps = {
  card: Card;
  columnId: string;
  columns: Column[];
  onDelete: (cardId: string) => void;
  onEdit: (cardId: string, title: string, details: string) => void;
  onMove: (cardId: string, columnId: string) => void;
};

export const KanbanCard = ({
  card,
  columnId,
  columns,
  onDelete,
  onEdit,
  onMove,
}: KanbanCardProps) => {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(card.title);
  const [details, setDetails] = useState(card.details);
  const {
    attributes,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: card.id });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim()) return;
    onEdit(card.id, title.trim(), details.trim());
    setEditing(false);
  };

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={clsx(
        "rounded-2xl border border-transparent bg-white px-4 py-4 shadow-[0_12px_24px_rgba(3,33,71,0.08)]",
        "transition-all duration-150",
        isDragging && "opacity-60 shadow-[0_18px_32px_rgba(3,33,71,0.16)]"
      )}
      data-testid={`card-${card.id}`}
    >
      {editing ? (
        <form onSubmit={handleSubmit} className="space-y-3">
          <label className="block text-xs font-semibold text-[var(--navy-dark)]">
            Card title
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--stroke)] px-2 py-1 text-sm"
              required
              maxLength={200}
            />
          </label>
          <label className="block text-xs font-semibold text-[var(--navy-dark)]">
            Details
            <textarea
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--stroke)] px-2 py-1 text-sm"
              rows={3}
              maxLength={2000}
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="text-xs font-semibold text-[var(--secondary-purple)]">
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setTitle(card.title);
                setDetails(card.details);
                setEditing(false);
              }}
              className="text-xs font-semibold text-[var(--gray-text)]"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : <div className="flex items-start justify-between gap-3">
        <div>
          <button
            ref={setActivatorNodeRef}
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Drag ${card.title}`}
            className="mb-2 rounded border border-[var(--stroke)] px-2 py-1 text-xs text-[var(--gray-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-blue)]"
          >
            Drag
          </button>
          <h4 className="font-display text-base font-semibold text-[var(--navy-dark)]">
            {card.title}
          </h4>
          <p className="mt-2 text-sm leading-6 text-[var(--gray-text)]">
            {card.details}
          </p>
        </div>
        <div className="flex flex-col items-end">
          <label className="sr-only" htmlFor={`move-${card.id}`}>
            Move {card.title} to column
          </label>
          <select
            id={`move-${card.id}`}
            value={columnId}
            onChange={(event) => onMove(card.id, event.target.value)}
            className="mb-2 max-w-32 rounded border border-[var(--stroke)] bg-white px-2 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-blue)]"
          >
            {columns.map((column) => (
              <option key={column.id} value={column.id}>
                {column.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="rounded-full border border-transparent px-2 py-1 text-xs font-semibold text-[var(--primary-blue)] transition hover:border-[var(--stroke)]"
            aria-label={`Edit ${card.title}`}
          >
            Edit
          </button>
          <button
            type="button"
            onClick={() => onDelete(card.id)}
            className="rounded-full border border-transparent px-2 py-1 text-xs font-semibold text-[var(--gray-text)] transition hover:border-[var(--stroke)] hover:text-[var(--navy-dark)]"
            aria-label={`Delete ${card.title}`}
          >
            Remove
          </button>
        </div>
      </div>}
    </article>
  );
};

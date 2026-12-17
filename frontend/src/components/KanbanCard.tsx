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
        "min-w-0 rounded-2xl border border-[var(--stroke)] bg-white p-4 shadow-[0_4px_12px_rgba(3,33,71,0.05)]",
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
      ) : <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            ref={setActivatorNodeRef}
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Drag ${card.title}`}
            className="cursor-grab rounded-lg border border-[var(--stroke)] px-2 py-1 text-xs text-[var(--gray-text)] active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-blue)]"
          >
            Drag
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded-lg p-2 text-[var(--gray-text)] transition hover:bg-[var(--surface)] hover:text-[var(--primary-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-blue)]"
              aria-label={`Edit ${card.title}`}
              title="Edit card"
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => onDelete(card.id)}
              className="rounded-lg p-2 text-[var(--gray-text)] transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-blue)]"
              aria-label={`Delete ${card.title}`}
              title="Delete card"
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                <path d="M10 10v6M14 10v6" />
              </svg>
            </button>
          </div>
        </div>
        <h4 className="break-words font-display text-base font-semibold text-[var(--navy-dark)]">
          {card.title}
        </h4>
        <p className="mt-2 break-words text-sm leading-6 text-[var(--gray-text)]">
          {card.details}
        </p>
        <label className="sr-only" htmlFor={`move-${card.id}`}>
          Move {card.title} to column
        </label>
        <select
          id={`move-${card.id}`}
          value={columnId}
          onChange={(event) => onMove(card.id, event.target.value)}
          className="mt-4 w-full rounded-lg border border-[var(--stroke)] bg-[var(--surface)] px-2 py-2 text-xs text-[var(--navy-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-blue)]"
          >
          {columns.map((column) => (
            <option key={column.id} value={column.id}>
              {column.title}
            </option>
          ))}
        </select>
      </div>}
    </article>
  );
};

"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  sendAiChat,
  type ConversationMessage,
} from "@/lib/api";
import type { BoardData } from "@/lib/kanban";

const chatStorageKey = "pm-ai-chat-v1";

type StoredChat = {
  messages: ConversationMessage[];
  question: string;
};

const isStoredChat = (value: unknown): value is StoredChat =>
  typeof value === "object" &&
  value !== null &&
  "messages" in value &&
  Array.isArray(value.messages) &&
  value.messages.every(
    (message) =>
      typeof message === "object" &&
      message !== null &&
      "role" in message &&
      (message.role === "user" || message.role === "assistant") &&
      "content" in message &&
      typeof message.content === "string" &&
      message.content.length <= 4000
  ) &&
  "question" in value &&
  typeof value.question === "string" &&
  value.question.length <= 2000;

const loadChat = (storageKey: string): StoredChat => {
  if (typeof window === "undefined") return { messages: [], question: "" };
  const saved = sessionStorage.getItem(storageKey);
  if (!saved) return { messages: [], question: "" };
  try {
    const parsed: unknown = JSON.parse(saved);
    if (isStoredChat(parsed)) {
      return {
        messages: parsed.messages.slice(-20),
        question: parsed.question,
      };
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  sessionStorage.removeItem(storageKey);
  return { messages: [], question: "" };
};

type Props = {
  token: string;
  boardId?: number;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onBoardUpdate: (board: BoardData, revision: number) => void;
  onBoardConflict: () => void;
  onSessionExpired: () => void;
};

export const AIChatSidebar = ({
  token,
  boardId,
  disabled,
  onBusyChange,
  onBoardUpdate,
  onBoardConflict,
  onSessionExpired,
}: Props) => {
  const [open, setOpen] = useState(false);
  const storageKey = boardId === undefined ? chatStorageKey : `${chatStorageKey}-${boardId}`;
  const [chat, setChat] = useState(() => loadChat(storageKey));
  const { messages, question } = chat;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({ messages: messages.slice(-20), question })
    );
  }, [messages, question, storageKey]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const currentQuestion = question.trim();
    if (!currentQuestion || busy || disabled) return;

    setBusy(true);
    onBusyChange(true);
    setError("");
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({ messages: messages.slice(-20), question: currentQuestion })
    );
    try {
      const response = await sendAiChat(token, currentQuestion, messages, boardId);
      const nextMessages: ConversationMessage[] = [
        ...messages,
        { role: "user" as const, content: currentQuestion },
        { role: "assistant" as const, content: response.assistant_text },
      ].slice(-20);
      setChat({ messages: nextMessages, question: "" });
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ messages: nextMessages, question: "" })
      );
      if (response.board && response.revision !== null) {
        onBoardUpdate(response.board, response.revision);
      }
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        onSessionExpired();
      } else if (requestError instanceof ApiError && requestError.status === 409) {
        setError(
          "The board changed while the AI request was running. The current board has been reloaded; review it before retrying."
        );
        onBoardConflict();
      } else {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Unable to send your message."
        );
      }
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          aria-label="Open AI assistant"
          aria-expanded={false}
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 rounded-full bg-[var(--secondary-purple)] px-5 py-3 text-sm font-semibold text-white shadow-[var(--shadow)] transition hover:brightness-110"
        >
          AI assistant
        </button>
      )}
      {open && (
        <aside
          aria-label="AI assistant"
          className="fixed bottom-5 right-5 z-40 flex h-[min(40rem,calc(100dvh-2.5rem))] w-80 max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-3xl border border-[var(--stroke)] bg-white shadow-[var(--shadow)] sm:w-96"
        >
          <header className="flex items-center justify-between border-b border-[var(--stroke)] px-5 py-4">
            <div>
              <h2 className="font-display text-lg font-semibold">AI assistant</h2>
              <p className="text-xs text-[var(--gray-text)]">
                Ask about your board or request changes.
              </p>
              <p className="text-xs text-[var(--gray-text)]">
                Your board and conversation are sent to OpenRouter.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-full px-3 py-2 text-sm font-semibold text-[var(--primary-blue)] hover:bg-[var(--surface)]"
            >
              Close
            </button>
          </header>

          <div
            role="log"
            aria-label="Conversation"
            aria-live="polite"
            className="flex-1 space-y-3 overflow-y-auto p-4"
          >
            {messages.length === 0 && (
              <p className="rounded-2xl bg-[var(--surface)] p-4 text-sm leading-6 text-[var(--gray-text)]">
                Ask a question or tell the assistant how to update a card or
                column.
              </p>
            )}
            {messages.map((message, index) => (
              <div
                key={`${message.role}-${index}`}
                className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-6 ${
                  message.role === "user"
                    ? "ml-auto bg-[var(--primary-blue)] text-white"
                    : "bg-[var(--surface)] text-[var(--navy-dark)]"
                }`}
              >
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider opacity-70">
                  {message.role === "user" ? "You" : "Assistant"}
                </p>
                <p className="whitespace-pre-wrap">{message.content}</p>
              </div>
            ))}
            {busy && (
              <p role="status" className="text-sm text-[var(--gray-text)]">
                Thinking...
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}
          </div>

          {disabled && (
            <p className="px-4 pb-2 text-xs text-amber-800" role="status">
              Save board changes before sending a message.
            </p>
          )}
          <form
            onSubmit={(event) => void handleSubmit(event)}
            className="border-t border-[var(--stroke)] p-4"
          >
            <label htmlFor="ai-chat-question" className="sr-only">
              Message AI assistant
            </label>
            <textarea
              id="ai-chat-question"
              value={question}
              maxLength={2000}
              onChange={(event) =>
                setChat((current) => ({ ...current, question: event.target.value }))
              }
              placeholder="Ask a question or request a change..."
              rows={3}
              disabled={busy}
              className="w-full resize-none rounded-2xl border border-[var(--stroke)] px-4 py-3 text-sm outline-none transition focus:border-[var(--primary-blue)] disabled:bg-[var(--surface)]"
            />
            <button
              type="submit"
              disabled={busy || disabled || !question.trim()}
              className="mt-3 w-full rounded-full bg-[var(--secondary-purple)] px-4 py-3 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Sending..." : "Send"}
            </button>
          </form>
        </aside>
      )}
    </>
  );
};

import type { BoardData } from "@/lib/kanban";

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

type BoardResponse = {
  board: BoardData;
  import_available: boolean;
  revision: number;
};

export type ConversationMessage = {
  role: "user" | "assistant";
  content: string;
};

export type AIChatResponse = {
  assistant_text: string;
  board: BoardData | null;
  revision: number | null;
};

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...options, headers });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const detail =
      typeof body === "object" && body !== null && "detail" in body
        ? body.detail
        : null;
    throw new ApiError(
      typeof detail === "string" ? detail : `Request failed (${response.status}).`,
      response.status
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function login(username: string, password: string): Promise<string> {
  const result = await request<{ access_token: string }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  return result.access_token;
}

export const logout = (token: string) =>
  request<void>("/api/auth/logout", { method: "POST" }, token);

export const getBoard = (token: string) =>
  request<BoardResponse>("/api/board", {}, token);

export const saveBoard = (token: string, board: BoardData, revision: number) =>
  request<BoardResponse>(
    "/api/board",
    {
      method: "PUT",
      body: JSON.stringify(board),
      headers: { "X-Board-Revision": String(revision) },
    },
    token
  );

export const importBoard = (token: string, board: unknown) =>
  request<BoardResponse>(
    "/api/board/import",
    { method: "POST", body: JSON.stringify(board) },
    token
  );

const maxHistoryMessages = 10;

export const sendAiChat = (
  token: string,
  question: string,
  history: ConversationMessage[]
) =>
  request<AIChatResponse>(
    "/api/ai/chat",
    {
      method: "POST",
      body: JSON.stringify({
        question,
        history: history.slice(-maxHistoryMessages),
      }),
    },
    token
  );

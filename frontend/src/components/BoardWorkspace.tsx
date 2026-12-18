"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AIChatSidebar } from "@/components/AIChatSidebar";
import { KanbanBoard } from "@/components/KanbanBoard";
import { ApiError, getBoard, importBoard, login, saveBoard } from "@/lib/api";
import type { BoardData } from "@/lib/kanban";

const legacyBoardKey = "pm-kanban-board-v1";

type Props = {
  token: string;
  boardId: number;
  onBlockingChange: (blocked: boolean) => void;
  onTokenChanged: (token: string) => void;
  onSessionExpired: () => void;
  onSignOut: () => void;
  signingOut: boolean;
};

export const BoardWorkspace = ({
  token,
  boardId,
  onBlockingChange,
  onTokenChanged,
  onSessionExpired,
  onSignOut,
  signingOut,
}: Props) => {
  const [board, setBoard] = useState<BoardData | null>(null);
  const [serverBoard, setServerBoard] = useState<BoardData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "error">(
    "saved"
  );
  const [saveError, setSaveError] = useState("");
  const [sessionExpired, setSessionExpired] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [reauthenticating, setReauthenticating] = useState(false);
  const tokenRef = useRef(token);
  const serverRevision = useRef(0);
  const pending = useRef<BoardData | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    onBlockingChange((!board && !loadError) || saveStatus !== "saved" || aiBusy || signingOut);
  }, [board, loadError, saveStatus, aiBusy, signingOut, onBlockingChange]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        let result = await getBoard(tokenRef.current, boardId);
        if (active) setServerBoard(result.board);
        const legacy = sessionStorage.getItem(legacyBoardKey);
        if (legacy && result.import_available) {
          const previous: unknown = JSON.parse(legacy);
          try {
            result = await importBoard(tokenRef.current, previous, boardId);
            sessionStorage.removeItem(legacyBoardKey);
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 409) throw error;
            result = await getBoard(tokenRef.current, boardId);
            if (result.import_available) throw error;
            if (active) {
              setNotice(
                "The old tab data was not imported because the server board has changed. It remains in this tab."
              );
            }
          }
        } else if (legacy) {
          if (active) {
            setNotice(
              "The old tab data was not imported because the server board has changed. It remains in this tab."
            );
          }
        }
        if (active) {
          serverRevision.current = result.revision;
          setBoard(result.board);
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired();
        } else {
          setLoadError(
            error instanceof Error ? error.message : "Unable to load the board."
          );
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [onSessionExpired, boardId]);

  useEffect(() => {
    if (saveStatus === "saved") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveStatus]);

  const flush = async () => {
    if (saving.current || !pending.current) return;
    saving.current = true;
    setSaveStatus("saving");
    setSaveError("");

    while (pending.current) {
      const current = pending.current;
      pending.current = null;
      try {
        const saved = await saveBoard(
          tokenRef.current,
          current,
          serverRevision.current,
          boardId
        );
        serverRevision.current = saved.revision;
      } catch (error) {
        pending.current ??= current;
        saving.current = false;
        setSessionExpired(error instanceof ApiError && error.status === 401);
        setConflict(error instanceof ApiError && error.status === 409);
        setSaveError(
          error instanceof Error ? error.message : "Unable to save the board."
        );
        setSaveStatus("error");
        return;
      }
    }

    saving.current = false;
    setSaveStatus("saved");
  };

  const handleBoardChange = (next: BoardData) => {
    pending.current = next;
    setBoard(next);
    if (saveStatus !== "error") void flush();
  };

  const handleAiBoardUpdate = (next: BoardData, revision: number) => {
    serverRevision.current = revision;
    setBoard(next);
    setServerBoard(next);
  };

  const handleReload = async () => {
    try {
      const result = await getBoard(tokenRef.current, boardId);
      pending.current = null;
      serverRevision.current = result.revision;
      setBoard(result.board);
      setServerBoard(result.board);
      setConflict(false);
      setSaveError("");
      setSaveStatus("saved");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to reload.");
    }
  };

  const handleAiConflict = async () => {
    try {
      const result = await getBoard(tokenRef.current, boardId);
      serverRevision.current = result.revision;
      setBoard(result.board);
      setServerBoard(result.board);
      setNotice(
        "The board changed while the AI request was running. The current board has been reloaded."
      );
    } catch (error) {
      setNotice(
        `Unable to reload the changed board: ${
          error instanceof Error ? error.message : "Unknown error."
        } Refresh the page before continuing.`
      );
    }
  };

  const handleReauthenticate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setReauthenticating(true);
    try {
      const newToken = await login(username, password, boardId);
      tokenRef.current = newToken;
      onTokenChanged(newToken);
      setPassword("");
      setSessionExpired(false);
      void flush();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to sign in.");
    } finally {
      setReauthenticating(false);
    }
  };

  if (loadError) {
    return (
      <main className="mx-auto max-w-xl p-8">
        <p role="alert">Unable to load or import the board: {loadError}</p>
        <p>Your previous tab data has not been removed.</p>
        <button type="button" onClick={() => window.location.reload()}>
          Try again
        </button>
        {serverBoard && (
          <button
            type="button"
            className="ml-4 underline"
            onClick={() => {
              setBoard(serverBoard);
              setNotice("The old tab data was not imported and remains in this tab.");
              setLoadError("");
            }}
          >
            Use server board instead
          </button>
        )}
      </main>
    );
  }
  if (!board) {
    return <p role="status" className="p-8">Loading board...</p>;
  }

  return (
    <>
      {notice && (
        <p role="status" className="px-8 pt-4 text-sm text-amber-800">
          {notice}
        </p>
      )}
      {saveStatus === "saving" && (
        <p role="status" className="px-8 pt-4">Saving changes...</p>
      )}
      {saveStatus === "error" && (
        <div role="alert" className="space-y-2 px-8 pt-4 text-sm text-red-700">
          <p>Changes are not saved: {saveError}. Keep this page open.</p>
          {conflict ? (
            <button type="button" onClick={() => void handleReload()} className="underline">
              Discard my changes and reload the board
            </button>
          ) : sessionExpired ? (
            <form onSubmit={handleReauthenticate} className="flex flex-wrap gap-2">
              <label>
                Username
                <input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  required
                  className="ml-2 border p-1"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                  className="ml-2 border p-1"
                />
              </label>
              <button type="submit" disabled={reauthenticating} className="underline">
                Sign in and retry
              </button>
            </form>
          ) : (
            <button type="button" onClick={() => void flush()} className="underline">
              Retry save
            </button>
          )}
        </div>
      )}
      <div inert={aiBusy}>
        <KanbanBoard
          initialBoard={board}
          board={board}
          onBoardChange={handleBoardChange}
          onSignOut={onSignOut}
          signOutDisabled={saveStatus !== "saved" || signingOut || aiBusy}
        />
      </div>
      <AIChatSidebar
        token={token}
        boardId={boardId}
        disabled={saveStatus !== "saved"}
        onBusyChange={setAiBusy}
        onBoardUpdate={handleAiBoardUpdate}
        onBoardConflict={() => void handleAiConflict()}
        onSessionExpired={onSessionExpired}
      />
    </>
  );
};

"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AIChatSidebar } from "@/components/AIChatSidebar";
import { KanbanBoard } from "@/components/KanbanBoard";
import { ApiError, getBoard, importBoard, login, saveBoard } from "@/lib/api";
import type { BoardData } from "@/lib/kanban";

const legacyBoardKey = "pm-kanban-board-v1";

type Props = {
  token: string;
  onTokenChanged: (token: string) => void;
  onSessionExpired: () => void;
  onSignOut: () => void;
  signingOut: boolean;
};

export const BoardWorkspace = ({
  token,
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
  const [aiBusy, setAiBusy] = useState(false);
  const [boardRevision, setBoardRevision] = useState(0);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [reauthenticating, setReauthenticating] = useState(false);
  const tokenRef = useRef(token);
  const pending = useRef<BoardData | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        let result = await getBoard(tokenRef.current);
        if (active) setServerBoard(result.board);
        const legacy = sessionStorage.getItem(legacyBoardKey);
        if (legacy && result.import_available) {
          const previous: unknown = JSON.parse(legacy);
          try {
            result = await importBoard(tokenRef.current, previous);
            sessionStorage.removeItem(legacyBoardKey);
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 409) throw error;
            result = await getBoard(tokenRef.current);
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
        if (active) setBoard(result.board);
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
  }, [onSessionExpired]);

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
        await saveBoard(tokenRef.current, current);
      } catch (error) {
        pending.current ??= current;
        saving.current = false;
        setSessionExpired(error instanceof ApiError && error.status === 401);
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
    if (saveStatus !== "error") void flush();
  };

  const handleAiBoardUpdate = (next: BoardData) => {
    setBoard(next);
    setServerBoard(next);
    setBoardRevision((revision) => revision + 1);
  };

  const handleReauthenticate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setReauthenticating(true);
    try {
      const newToken = await login(username, password);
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
          {sessionExpired ? (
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
          key={boardRevision}
          initialBoard={board}
          onBoardChange={handleBoardChange}
          onSignOut={onSignOut}
          signOutDisabled={saveStatus !== "saved" || signingOut || aiBusy}
        />
      </div>
      <AIChatSidebar
        token={token}
        disabled={saveStatus !== "saved"}
        onBusyChange={setAiBusy}
        onBoardUpdate={handleAiBoardUpdate}
        onSessionExpired={onSessionExpired}
      />
    </>
  );
};

"use client";

import { useEffect, useState, type FormEvent } from "react";
import { BoardWorkspace } from "@/components/BoardWorkspace";
import {
  ApiError, changePassword, createBoard, deleteBoard, listBoards, renameBoard,
  type BoardSummary,
} from "@/lib/api";

type Props = {
  token: string;
  onTokenChanged: (token: string) => void;
  onSessionExpired: () => void;
  onSignOut: () => void;
  signingOut: boolean;
};

export const BoardsWorkspace = (props: Props) => {
  const { token, onSessionExpired } = props;
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [blocked, setBlocked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    let active = true;
    listBoards(token).then((result) => {
      if (!active) return;
      setBoards(result);
      setSelected((current) => current ?? result[0]?.id ?? null);
      if (!result.length) setError("No boards are available.");
    }).catch((failure: unknown) => {
      if (!active) return;
      if (failure instanceof ApiError && failure.status === 401) onSessionExpired();
      else setError(failure instanceof Error ? failure.message : "Unable to load boards.");
    });
    return () => { active = false; };
  }, [token, onSessionExpired]);

  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  };

  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(async () => {
      const board = await createBoard(props.token, name);
      setBoards((current) => [...current, board]);
      setBlocked(true);
      setSelected(board.id);
      setName("");
    });
  };

  const rename = () => {
    if (selected === null || !name.trim()) return;
    void run(async () => {
      await renameBoard(props.token, selected, name.trim());
      setBoards((current) => current.map((board) =>
        board.id === selected ? { ...board, name: name.trim() } : board
      ));
      setName("");
    });
  };

  const remove = () => {
    if (selected === null || !window.confirm("Delete this board and all its cards?")) return;
    void run(async () => {
      await deleteBoard(props.token, selected);
      const remaining = boards.filter((board) => board.id !== selected);
      setBoards(remaining);
      setBlocked(true);
      setSelected(remaining[0]?.id ?? null);
    });
  };

  const updatePassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(async () => {
      await changePassword(props.token, currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setShowPassword(false);
      setNotice("Password changed. Other sessions have been signed out.");
    });
  };

  return (
    <>
      <section aria-label="Board management" className="flex flex-wrap items-end gap-3 px-8 pt-5">
        <label className="text-sm font-semibold">
          Board
          <select aria-label="Board" value={selected ?? ""} disabled={blocked || busy}
            onChange={(event) => { setBlocked(true); setSelected(Number(event.target.value)); }}
            className="ml-2 rounded border p-2">
            {boards.map((board) => <option key={board.id} value={board.id}>{board.name}</option>)}
          </select>
        </label>
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <label className="text-sm font-semibold">
            Board name
            <input value={name} onChange={(event) => setName(event.target.value)}
              maxLength={100} className="ml-2 rounded border p-2" />
          </label>
          <button type="submit" disabled={blocked || busy || !name.trim()} className="rounded border px-3 py-2 disabled:opacity-50">Create board</button>
          <button type="button" onClick={rename} disabled={blocked || busy || !name.trim()} className="rounded border px-3 py-2 disabled:opacity-50">Rename board</button>
        </form>
        <button type="button" onClick={remove} disabled={blocked || busy || boards.length <= 1} className="rounded border px-3 py-2 disabled:opacity-50">Delete board</button>
        <button type="button" onClick={() => setShowPassword(!showPassword)} className="rounded border px-3 py-2">Change password</button>
      </section>
      {showPassword && (
        <form onSubmit={updatePassword} className="flex flex-wrap items-end gap-3 px-8 pt-4">
          <label>Current password <input type="password" autoComplete="current-password" required
            value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="rounded border p-2" /></label>
          <label>New password <input type="password" autoComplete="new-password" minLength={8} required
            value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="rounded border p-2" /></label>
          <button type="submit" disabled={busy} className="rounded border px-3 py-2 disabled:opacity-50">Save password</button>
        </form>
      )}
      {error && <p role="alert" className="px-8 pt-4 text-red-700">{error}</p>}
      {notice && <p role="status" className="px-8 pt-4">{notice}</p>}
      {selected !== null ? (
        <BoardWorkspace key={selected} {...props} signingOut={props.signingOut || busy}
          boardId={selected} onBlockingChange={setBlocked} />
      ) : (
        <div className="p-8">
          {!error && <p role="status">Loading boards...</p>}
          {error && <button type="button" onClick={props.onSignOut}>Sign out</button>}
        </div>
      )}
    </>
  );
};

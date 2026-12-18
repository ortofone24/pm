import { afterEach, expect, it, vi } from "vitest";
import {
  ApiError, changePassword, createBoard, deleteBoard, getBoard, listBoards,
  login, register, renameBoard, saveBoard, sendAiChat,
} from "@/lib/api";
import { initialData } from "@/lib/kanban";

afterEach(() => vi.unstubAllGlobals());

it("sends account and board operations with the correct authorization and board scope", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: "token" }))
    .mockResolvedValueOnce(Response.json({ access_token: "token" }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json([{ id: 2, name: "One" }]))
    .mockResolvedValueOnce(Response.json({ id: 3, name: "Two" }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ board: initialData, import_available: false, revision: 1 }))
    .mockResolvedValueOnce(Response.json({ board: initialData, import_available: false, revision: 2 }))
    .mockResolvedValueOnce(Response.json({ assistant_text: "OK", board: null, revision: null }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await register("alice", "password")).toBe("token");
  expect(await login("alice", "password", 2)).toBe("token");
  await changePassword("token", "password", "new-password");
  expect(await listBoards("token")).toEqual([{ id: 2, name: "One" }]);
  expect(await createBoard("token", "Two")).toEqual({ id: 3, name: "Two" });
  await renameBoard("token", 3, "Changed");
  await deleteBoard("token", 3);
  await getBoard("token", 2);
  await saveBoard("token", initialData, 1, 2);
  await sendAiChat("token", "Hello", [], 2);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    username: "alice", password: "password", expected_board_id: 2,
  });
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
    current_password: "password", new_password: "new-password",
  });
  expect(fetchMock.mock.calls[5][0]).toBe("/api/boards/3");
  expect(fetchMock.mock.calls[5][1].method).toBe("PATCH");
  expect(fetchMock.mock.calls[6][1].method).toBe("DELETE");
  for (const index of [7, 8, 9]) {
    const requestHeaders = fetchMock.mock.calls[index][1].headers as Headers;
    expect(requestHeaders.get("Authorization")).toBe("Bearer token");
    expect(requestHeaders.get("X-Board-Id")).toBe("2");
  }
  expect((fetchMock.mock.calls[8][1].headers as Headers).get("X-Board-Revision")).toBe("1");
});

it("reports API errors rather than treating them as successful", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ detail: "Username already exists." }, { status: 409 })));
  await expect(register("alice", "password")).rejects.toEqual(
    new ApiError("Username already exists.", 409)
  );
});

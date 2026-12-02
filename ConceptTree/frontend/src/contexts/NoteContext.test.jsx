import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { listMock, toastMock, toast } = vi.hoisted(() => ({
  listMock: vi.fn(),
  toastMock: vi.fn(),
  toast: {},
}));
toast.error = toastMock;

vi.mock("../services/api", () => ({
  notesApi: {
    list: listMock,
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));
vi.mock("./AuthContext", () => ({
  useAuth: () => ({ isAuthenticated: true, isLoading: false }),
}));
vi.mock("./ToastContext", () => ({
  useToast: () => toast,
}));

const { NoteProvider, useNoteContext } = await import("./NoteContext.jsx");

function Harness() {
  const { actions } = useNoteContext();
  return <button onClick={actions.refreshNotes}>refresh</button>;
}

describe("NoteContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listMock.mockResolvedValue([]);
  });

  it("exposes refreshNotes for tab-driven refreshes", async () => {
    render(
      <NoteProvider>
        <Harness />
      </NoteProvider>,
    );

    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "refresh" }));

    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
  });
});

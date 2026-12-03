import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { LiveEventDTO } from "@pingo/shared-types";
import {
  LiveEventsContext,
  type LiveEventsListener,
} from "@/shared/contexts/liveEventsContext";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";
import { makeHistorySync } from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const devices = vi.hoisted(() => ({
  listHistorySyncs: vi.fn(),
  cancelHistorySync: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
const showSuccess = vi.hoisted(() => vi.fn());
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({ showSuccess, showError: vi.fn() }),
}));

const { HistorySyncWidget, HISTORY_SYNC_HIDE_MS } =
  await import("./HistorySyncWidget");

let listeners: LiveEventsListener[] = [];
const live = {
  subscribe: (listener: LiveEventsListener) => {
    listeners.push(listener);
    return () => {
      listeners = listeners.filter((item) => item !== listener);
    };
  },
};
/** The cache tells its screens on a later tick: wait for it. */
const emit = (event: LiveEventDTO) =>
  act(async () => {
    listeners.forEach((listener) => listener.onEvent?.(event));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const progress = (
  historySync: NonNullable<LiveEventDTO["historySync"]>,
): LiveEventDTO => ({
  type: "history_sync.progress",
  deviceId: "d1",
  chatId: null,
  messageId: null,
  historySync,
});

const render = () =>
  renderWithProviders(
    <LiveEventsContext.Provider value={live}>
      <HistorySyncWidget />
    </LiveEventsContext.Provider>,
  );
const widget = async () =>
  within(
    await screen.findByRole("region", { name: "Sincronização do histórico" }),
  );
const bar = (view: Awaited<ReturnType<typeof widget>>) =>
  view.getByRole("progressbar", { name: "Progresso de Vendas" });

beforeEach(() => {
  vi.resetAllMocks();
  listeners = [];
  localStorage.clear();
  devices.listHistorySyncs.mockResolvedValue([makeHistorySync()]);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("HistorySyncWidget", () => {
  it("shows nothing while no import moves", async () => {
    devices.listHistorySyncs.mockResolvedValue([]);
    render();
    await waitFor(() =>
      expect(devices.listHistorySyncs).toHaveBeenCalledWith(
        { active: true },
        expect.anything(),
      ),
    );
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("follows the progress from the live stream, with no read per step", async () => {
    render();
    const view = await widget();
    expect(view.getByText("Vendas")).toBeVisible();
    expect(bar(view)).toHaveAttribute("aria-valuenow", "40");
    expect(view.getByText("4 de 10 conversas")).toBeVisible();

    await emit(
      progress({
        id: "s1",
        status: "RUNNING",
        done: 7,
        total: 10,
        errorCode: null,
      }),
    );
    expect(bar(view)).toHaveAttribute("aria-valuenow", "70");
    expect(view.getByText("70%")).toBeVisible();
    expect(devices.listHistorySyncs).toHaveBeenCalledTimes(1);
  });

  it("reads the list when an import it does not know starts", async () => {
    devices.listHistorySyncs.mockResolvedValue([]);
    render();
    await waitFor(() => expect(devices.listHistorySyncs).toHaveBeenCalled());
    devices.listHistorySyncs.mockResolvedValue([
      makeHistorySync({ id: "s2", deviceName: "Suporte", trigger: "PAIRING" }),
    ]);
    await emit(
      progress({
        id: "s2",
        status: "RUNNING",
        done: 5,
        total: 100,
        errorCode: null,
      }),
    );
    expect((await widget()).getByText("Suporte")).toBeVisible();
  });

  it("shrinks to a pill and back, and remembers it across a reload", async () => {
    const { unmount } = render();
    const view = await widget();
    await userEvent.click(view.getByRole("button", { name: "Minimizar" }));
    expect(view.queryByText("Vendas")).not.toBeInTheDocument();
    expect(
      view.getByRole("button", { name: "Mostrar a sincronização" }),
    ).toHaveTextContent("Histórico 40%");
    expect(localStorage.getItem(STORAGE_KEYS.historySyncMinimized)).toBe("1");

    unmount();
    render();
    const again = await widget();
    await userEvent.click(
      again.getByRole("button", { name: "Mostrar a sincronização" }),
    );
    expect(again.getByText("Vendas")).toBeVisible();
    expect(localStorage.getItem(STORAGE_KEYS.historySyncMinimized)).toBeNull();
  });

  it("cancels only after a confirmation", async () => {
    devices.cancelHistorySync.mockResolvedValue(
      makeHistorySync({ status: "CANCELED" }),
    );
    render();
    const view = await widget();
    await userEvent.click(view.getByRole("button", { name: "Cancelar" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(devices.cancelHistorySync).not.toHaveBeenCalled();
    await userEvent.click(
      dialog.getByRole("button", { name: "Cancelar sincronização" }),
    );

    await waitFor(() =>
      expect(devices.cancelHistorySync).toHaveBeenCalledWith("s1"),
    );
    expect(showSuccess).toHaveBeenCalledWith("Sincronização cancelada.");
    expect(await view.findByText("Cancelada")).toBeVisible();
  });

  it("keeps going when the cancel is not confirmed", async () => {
    render();
    const view = await widget();
    await userEvent.click(view.getByRole("button", { name: "Cancelar" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    await userEvent.click(dialog.getByRole("button", { name: "Continuar" }));
    expect(devices.cancelHistorySync).not.toHaveBeenCalled();
    expect(bar(view)).toBeVisible();
  });

  it("says why an import failed, and stays until it is closed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render();
    const view = await widget();
    await emit(
      progress({
        id: "s1",
        status: "FAILED",
        done: 4,
        total: 10,
        errorCode: "HISTORY_SYNC_UNAVAILABLE",
      }),
    );
    expect(view.getByText("Não foi possível concluir")).toBeVisible();
    expect(view.getByText(/O celular desconectou/)).toBeVisible();
    expect(view.queryByRole("progressbar")).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(HISTORY_SYNC_HIDE_MS * 2));
    expect(view.getByText("Vendas")).toBeVisible();
    await userEvent.click(view.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("leaves by itself a moment after it is done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render();
    const view = await widget();
    await emit(
      progress({
        id: "s1",
        status: "DONE",
        done: 10,
        total: 10,
        errorCode: null,
      }),
    );
    expect(view.getByText("Concluída")).toBeVisible();

    await act(() => vi.advanceTimersByTimeAsync(HISTORY_SYNC_HIDE_MS + 100));
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});

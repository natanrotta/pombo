import { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mocked } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  type DefaultOptions,
} from "@tanstack/react-query";
import { makeOfficialDevice, makeWhatsAppDevice } from "@/test/factories";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { queryKeys } from "@/core/query/queryKeys";
import {
  LiveEventsContext,
  type LiveEventsListener,
} from "@/shared/contexts/liveEventsContext";
import type {
  Device,
  DeviceGroup,
  DeviceQr,
  WhatsAppDevice,
} from "@/modules/devices/domain/entities/Device";
import type { DeviceRepository } from "@/modules/devices/domain/repositories/DeviceRepository";
import {
  devicesPollInterval,
  useCreateDevice,
  useConnectDevice,
  useDeleteDevice,
  useDeviceDetail,
  useDeviceGroups,
  useDeviceQr,
  useDevicesList,
  useDisconnectDevice,
  usePrefetchDevice,
  useRefreshDevice,
  useRefreshDeviceProfile,
  useRenameDevice,
  useUnlinkDevice,
  useUpdateDeviceWebhooks,
} from "./useDevices";

// Mock at the repository boundary: the hooks' contract is what they ask the
// repository for and what they do to the query cache with the answer.
const { devicesRepository, handleErrorMock } = vi.hoisted(() => ({
  devicesRepository: {
    list: vi.fn(),
    getById: vi.fn(),
    create: vi.fn(),
    updateWebhooks: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    unlink: vi.fn(),
    rename: vi.fn(),
    getQr: vi.fn(),
    listGroups: vi.fn(),
    delete: vi.fn(),
    refreshProfile: vi.fn(),
  } as unknown as Mocked<DeviceRepository>,
  handleErrorMock: vi.fn(),
}));

vi.mock("@/core/di/repositories", () => ({
  repositories: { devices: devicesRepository },
}));

vi.mock("@/core/query/useErrorHandler", () => ({
  useErrorHandler: () => ({ handleError: handleErrorMock }),
}));

const makeDevice = (id: string, overrides: Partial<WhatsAppDevice> = {}) =>
  makeWhatsAppDevice({
    id,
    name: `Device ${id}`,
    status: "DISCONNECTED",
    ...overrides,
  });

const deviceA = makeDevice("a");
const deviceB = makeDevice("b");
const deviceC = makeDevice("c");
const deviceD = makeDevice("d");

/** A promise the test settles by hand, to observe the in-flight window. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createQueryClient(queries: DefaultOptions["queries"] = {}) {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, ...queries },
      mutations: { retry: false },
    },
  });
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

function listIds(queryClient: QueryClient) {
  return queryClient
    .getQueryData<Device[]>(queryKeys.devices.list())
    ?.map((device) => device.id);
}

function isInvalidated(queryClient: QueryClient, queryKey: readonly unknown[]) {
  return queryClient.getQueryState(queryKey)?.isInvalidated ?? false;
}

const inboxKey = (deviceIds: string[]) =>
  queryKeys.conversations.inbox({
    tab: "all",
    channel: null,
    deviceIds,
    search: "",
  });

function hasQuery(queryClient: QueryClient, queryKey: readonly unknown[]) {
  return (
    queryClient.getQueryCache().find({ queryKey, exact: true }) !== undefined
  );
}

let queryClient: QueryClient;

beforeEach(() => {
  vi.resetAllMocks();
  queryClient = createQueryClient();
});

afterEach(() => {
  queryClient.clear();
});

describe("devicesPollInterval", () => {
  const now = Date.parse("2026-12-02T12:00:00.000Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it("watches closely only while a session connects or pairs", () => {
    expect(devicesPollInterval(undefined, now)).toBe(15_000);
    expect(devicesPollInterval([deviceA], now)).toBe(15_000);
    expect(
      devicesPollInterval(
        [
          deviceA,
          makeDevice("q", {
            status: "QR_PENDING",
            statusChangedAt: ago(5_000),
          }),
        ],
        now,
      ),
    ).toBe(3_000);
    expect(
      devicesPollInterval(
        [makeDevice("c", { status: "CONNECTING", statusChangedAt: ago(0) })],
        now,
      ),
    ).toBe(3_000);
    // Meta's first webhook can take days: no reason to hurry.
    expect(
      devicesPollInterval(
        [
          makeOfficialDevice({
            status: "PENDING_WEBHOOK",
            statusChangedAt: ago(0),
          }),
        ],
        now,
      ),
    ).toBe(15_000);
  });

  it("goes back to the slow poll two minutes into a pairing", () => {
    const pairing = (since: number) =>
      makeDevice("q", { status: "QR_PENDING", statusChangedAt: ago(since) });
    expect(devicesPollInterval([pairing(119_000)], now)).toBe(3_000);
    expect(devicesPollInterval([pairing(120_000)], now)).toBe(15_000);
    // No change on record: nothing says the pairing is recent.
    expect(
      devicesPollInterval(
        [makeDevice("c", { status: "CONNECTING", statusChangedAt: null })],
        now,
      ),
    ).toBe(15_000);
  });
});

describe("useDevicesList", () => {
  it("loads the device list from the repository", async () => {
    devicesRepository.list.mockResolvedValue([deviceA, deviceB]);

    const { result } = renderHook(() => useDevicesList(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([deviceA, deviceB]);
    expect(devicesRepository.list).toHaveBeenCalledTimes(1);
  });

  it("aborts the request when the query is cancelled", async () => {
    devicesRepository.list.mockReturnValue(new Promise<Device[]>(() => {}));

    renderHook(() => useDevicesList(), {
      wrapper: createWrapper(queryClient),
    });
    await waitFor(() =>
      expect(devicesRepository.list).toHaveBeenCalledTimes(1),
    );
    const signal = devicesRepository.list.mock.calls[0]![0] as AbortSignal;
    expect(signal.aborted).toBe(false);

    await act(() =>
      queryClient.cancelQueries({ queryKey: queryKeys.devices.list() }),
    );

    expect(signal.aborted).toBe(true);
  });

  it("does not poll during a delete, and polls again after it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let finish = () => {};
      devicesRepository.list.mockResolvedValue([deviceA, deviceB]);
      devicesRepository.delete.mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      );
      const { result } = renderHook(
        () => ({ list: useDevicesList(), remove: useDeleteDevice() }),
        { wrapper: createWrapper(queryClient) },
      );
      await waitFor(() => expect(result.current.list.isSuccess).toBe(true));

      act(() => result.current.remove.mutate(deviceA));
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(devicesRepository.list).toHaveBeenCalledTimes(1);
      expect(result.current.list.data).toEqual([deviceB]);

      devicesRepository.list.mockResolvedValue([deviceB]);
      await act(async () => finish());
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      // The one after the delete, and then the polls.
      expect(devicesRepository.list.mock.calls.length).toBeGreaterThan(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("useDeviceDetail", () => {
  it("loads the device by id", async () => {
    devicesRepository.getById.mockResolvedValue(deviceB);

    const { result } = renderHook(() => useDeviceDetail("b"), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.data).toEqual(deviceB));
    expect(devicesRepository.getById).toHaveBeenCalledWith(
      "b",
      expect.any(AbortSignal),
    );
  });

  it("does not fetch while the id is empty", () => {
    const { result } = renderHook(() => useDeviceDetail(""), {
      wrapper: createWrapper(queryClient),
    });

    expect(result.current.fetchStatus).toBe("idle");
    expect(devicesRepository.getById).not.toHaveBeenCalled();
  });
});

describe("useCreateDevice", () => {
  it("returns the created device and invalidates the list", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA]);
    const created = { id: "new", webhookSecret: "whsec_once" };
    devicesRepository.create.mockResolvedValue(created);

    const { result } = renderHook(() => useCreateDevice(), {
      wrapper: createWrapper(queryClient),
    });

    let returned: unknown;
    await act(async () => {
      returned = await result.current.mutateAsync({ name: "Novo" });
    });

    expect(devicesRepository.create).toHaveBeenCalledWith({ name: "Novo" });
    expect(returned).toEqual(created);
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(true);
    expect(handleErrorMock).not.toHaveBeenCalled();
  });

  it("routes a failure to the error handler, and refreshes the list: it may exist", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA]);
    const failure = new Error("DEVICE_NAME_TAKEN");
    devicesRepository.create.mockRejectedValue(failure);

    const { result } = renderHook(() => useCreateDevice(), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current.mutate({ name: "Duplicado" }));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(handleErrorMock).toHaveBeenCalledWith(failure);
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(true);
  });
});

describe("usePrefetchDevice", () => {
  it("fills the detail cache from the repository", async () => {
    devicesRepository.getById.mockResolvedValue(deviceC);

    const { result } = renderHook(() => usePrefetchDevice(), {
      wrapper: createWrapper(queryClient),
    });

    await act(() => result.current("c"));

    expect(devicesRepository.getById).toHaveBeenCalledWith(
      "c",
      expect.any(AbortSignal),
    );
    expect(queryClient.getQueryData(queryKeys.devices.detail("c"))).toEqual(
      deviceC,
    );
  });

  it("keeps a stable callback across re-renders", () => {
    const { result, rerender } = renderHook(() => usePrefetchDevice(), {
      wrapper: createWrapper(queryClient),
    });
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
  });
});

describe("useRefreshDevice", () => {
  it("invalidates only that device's detail and the list", () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA, deviceB]);
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    queryClient.setQueryData(queryKeys.devices.detail("b"), deviceB);
    queryClient.setQueryData(queryKeys.devices.qr("a"), {
      status: "QR_PENDING",
      qr: "qr-a",
    });
    queryClient.setQueryData(queryKeys.devices.groups("a"), []);

    const { result } = renderHook(() => useRefreshDevice(), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current("a"));

    expect(isInvalidated(queryClient, queryKeys.devices.detail("a"))).toBe(
      true,
    );
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(true);
    expect(isInvalidated(queryClient, queryKeys.devices.detail("b"))).toBe(
      false,
    );
    expect(isInvalidated(queryClient, queryKeys.devices.qr("a"))).toBe(false);
    expect(isInvalidated(queryClient, queryKeys.devices.groups("a"))).toBe(
      false,
    );
  });

  it("leaves the list alone while a delete is in flight", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA, deviceB]);
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    devicesRepository.delete.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(
      () => ({ remove: useDeleteDevice(), refresh: useRefreshDevice() }),
      { wrapper: createWrapper(queryClient) },
    );
    act(() => result.current.remove.mutate({ id: "b", type: "WHATSAPP" }));
    await waitFor(() => expect(result.current.remove.isPending).toBe(true));

    act(() => result.current.refresh("a"));

    expect(isInvalidated(queryClient, queryKeys.devices.detail("a"))).toBe(
      true,
    );
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(false);
  });

  it("refetches an observed detail after the invalidation", async () => {
    devicesRepository.getById
      .mockResolvedValueOnce(makeDevice("a", { status: "QR_PENDING" }))
      .mockResolvedValueOnce(makeDevice("a", { status: "CONNECTED" }));

    const { result } = renderHook(
      () => ({ detail: useDeviceDetail("a"), refresh: useRefreshDevice() }),
      { wrapper: createWrapper(queryClient) },
    );
    await waitFor(() =>
      expect(result.current.detail.data?.status).toBe("QR_PENDING"),
    );

    act(() => result.current.refresh("a"));

    await waitFor(() =>
      expect(result.current.detail.data?.status).toBe("CONNECTED"),
    );
    expect(devicesRepository.getById).toHaveBeenCalledTimes(2);
  });
});

describe("useDeleteDevice", () => {
  it("removes the device from the list before the repository call resolves", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [
      deviceA,
      deviceB,
      deviceC,
    ]);
    const pending = deferred<void>();
    devicesRepository.delete.mockReturnValue(pending.promise);

    const { result } = renderHook(() => useDeleteDevice(), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current.mutate(deviceB));

    await waitFor(() => expect(listIds(queryClient)).toEqual(["a", "c"]));
    expect(devicesRepository.delete).toHaveBeenCalledWith(deviceB);
    expect(result.current.isPending).toBe(true);

    await act(async () => pending.resolve());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listIds(queryClient)).toEqual(["a", "c"]);
  });

  it("cancels an in-flight list fetch so a stale response cannot resurrect the device", async () => {
    const staleRefetch = deferred<Device[]>();
    devicesRepository.list
      .mockResolvedValueOnce([deviceA, deviceB, deviceC])
      .mockReturnValueOnce(staleRefetch.promise);
    const pendingDelete = deferred<void>();
    devicesRepository.delete.mockReturnValue(pendingDelete.promise);

    const { result } = renderHook(
      () => ({ list: useDevicesList(), remove: useDeleteDevice() }),
      { wrapper: createWrapper(queryClient) },
    );
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));

    act(() => {
      void result.current.list.refetch();
    });
    await waitFor(() =>
      expect(
        queryClient.isFetching({ queryKey: queryKeys.devices.list() }),
      ).toBe(1),
    );

    act(() => result.current.remove.mutate(deviceB));
    await waitFor(() => expect(listIds(queryClient)).toEqual(["a", "c"]));

    await act(async () => staleRefetch.resolve([deviceA, deviceB, deviceC]));

    expect(listIds(queryClient)).toEqual(["a", "c"]);
  });

  it("puts a failed device back at its original position and reports the error", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [
      deviceA,
      deviceB,
      deviceC,
    ]);
    const failure = new Error("boom");
    devicesRepository.delete.mockRejectedValue(failure);

    const { result } = renderHook(() => useDeleteDevice(), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current.mutate(deviceB));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(queryClient.getQueryData(queryKeys.devices.list())).toEqual([
      deviceA,
      deviceB,
      deviceC,
    ]);
    expect(handleErrorMock).toHaveBeenCalledTimes(1);
    expect(handleErrorMock).toHaveBeenCalledWith(failure);
  });

  it("restores only the failed device when another delete already removed a device", async () => {
    // A whole-snapshot rollback would bring B back here — this test pins the
    // per-device restore.
    queryClient.setQueryData(queryKeys.devices.list(), [
      deviceA,
      deviceB,
      deviceC,
      deviceD,
    ]);
    const deleteA = deferred<void>();
    const deleteB = deferred<void>();
    devicesRepository.delete.mockImplementation(({ id }) =>
      id === "a" ? deleteA.promise : deleteB.promise,
    );

    const { result } = renderHook(
      () => ({ first: useDeleteDevice(), second: useDeleteDevice() }),
      { wrapper: createWrapper(queryClient) },
    );

    act(() => result.current.first.mutate(deviceA));
    await waitFor(() => expect(listIds(queryClient)).toEqual(["b", "c", "d"]));

    act(() => result.current.second.mutate(deviceB));
    await waitFor(() => expect(listIds(queryClient)).toEqual(["c", "d"]));

    await act(async () => deleteB.resolve());
    await waitFor(() => expect(result.current.second.isSuccess).toBe(true));

    const failure = new Error("A could not be deleted");
    await act(async () => deleteA.reject(failure));
    await waitFor(() => expect(result.current.first.isError).toBe(true));

    expect(listIds(queryClient)).toEqual(["a", "c", "d"]);
    expect(handleErrorMock).toHaveBeenCalledTimes(1);
    expect(handleErrorMock).toHaveBeenCalledWith(failure);
  });

  it("keeps the failed device after the devices that preceded it when neighbours changed", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [
      deviceA,
      deviceB,
      deviceC,
    ]);
    const pending = deferred<void>();
    devicesRepository.delete.mockReturnValue(pending.promise);

    const { result } = renderHook(() => useDeleteDevice(), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current.mutate(deviceB));
    await waitFor(() => expect(listIds(queryClient)).toEqual(["a", "c"]));

    // A device arrives at the front while the delete is in flight.
    act(() => {
      queryClient.setQueryData<Device[]>(
        queryKeys.devices.list(),
        (devices) => [deviceD, ...(devices ?? [])],
      );
    });

    await act(async () => pending.reject(new Error("boom")));
    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(listIds(queryClient)).toEqual(["d", "a", "b", "c"]);
  });

  it("does not duplicate a failed device that is already back in the list", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA, deviceB]);
    const pending = deferred<void>();
    devicesRepository.delete.mockReturnValue(pending.promise);

    const { result } = renderHook(() => useDeleteDevice(), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current.mutate(deviceB));
    await waitFor(() => expect(listIds(queryClient)).toEqual(["a"]));

    act(() => {
      queryClient.setQueryData(queryKeys.devices.list(), [deviceB, deviceA]);
    });

    await act(async () => pending.reject(new Error("boom")));
    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(listIds(queryClient)).toEqual(["b", "a"]);
  });

  it("removes the deleted device's detail, qr and groups caches on success", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA, deviceB]);
    queryClient.setQueryData(queryKeys.devices.detail("b"), deviceB);
    queryClient.setQueryData<DeviceQr>(queryKeys.devices.qr("b", 1), {
      status: "QR_PENDING",
      qr: "qr-b",
    });
    queryClient.setQueryData<DeviceGroup[]>(queryKeys.devices.groups("b"), [
      { jid: "1@g.us", name: "Grupo" },
    ]);
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    queryClient.setQueryData<DeviceQr>(queryKeys.devices.qr("a", 1), {
      status: "QR_PENDING",
      qr: "qr-a",
    });
    for (const deviceIds of [["b"], []]) {
      queryClient.setQueryData(inboxKey(deviceIds), {});
    }
    queryClient.setQueryData(queryKeys.templates.list("b"), {});
    queryClient.setQueryData(queryKeys.templates.list("a"), {});
    devicesRepository.delete.mockResolvedValue(undefined);

    const { result } = renderHook(() => useDeleteDevice(), {
      wrapper: createWrapper(queryClient),
    });

    await act(() => result.current.mutateAsync(deviceB));

    expect(hasQuery(queryClient, queryKeys.devices.detail("b"))).toBe(false);
    expect(hasQuery(queryClient, queryKeys.devices.qr("b", 1))).toBe(false);
    expect(hasQuery(queryClient, queryKeys.devices.groups("b"))).toBe(false);
    for (const deviceIds of [["b"], []]) {
      expect(hasQuery(queryClient, inboxKey(deviceIds))).toBe(false);
    }
    expect(hasQuery(queryClient, queryKeys.templates.list("b"))).toBe(false);
    expect(hasQuery(queryClient, queryKeys.templates.list("a"))).toBe(true);
    expect(queryClient.getQueryData(queryKeys.devices.detail("a"))).toEqual(
      deviceA,
    );
    expect(hasQuery(queryClient, queryKeys.devices.qr("a", 1))).toBe(true);
  });

  it("keeps a detail query that still has a mounted observer", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA, deviceB]);
    queryClient.setQueryData<DeviceQr>(queryKeys.devices.qr("b", 1), {
      status: "DISCONNECTED",
      qr: null,
    });
    devicesRepository.getById.mockResolvedValue(deviceB);
    devicesRepository.delete.mockResolvedValue(undefined);

    const { result } = renderHook(
      () => ({ detail: useDeviceDetail("b"), remove: useDeleteDevice() }),
      { wrapper: createWrapper(queryClient) },
    );
    await waitFor(() => expect(result.current.detail.data).toEqual(deviceB));

    await act(() => result.current.remove.mutateAsync(deviceB));

    expect(hasQuery(queryClient, queryKeys.devices.detail("b"))).toBe(true);
    expect(result.current.detail.data).toEqual(deviceB);
    expect(hasQuery(queryClient, queryKeys.devices.qr("b", 1))).toBe(false);
    // The observer did not trigger a refetch of the deleted device.
    expect(devicesRepository.getById).toHaveBeenCalledTimes(1);
  });

  it("leaves the per-device caches alone when the delete fails", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceB]);
    queryClient.setQueryData(queryKeys.devices.detail("b"), deviceB);
    queryClient.setQueryData<DeviceGroup[]>(queryKeys.devices.groups("b"), []);
    devicesRepository.delete.mockRejectedValue(new Error("boom"));

    const { result } = renderHook(() => useDeleteDevice(), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current.mutate(deviceB));
    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(queryClient.getQueryData(queryKeys.devices.detail("b"))).toEqual(
      deviceB,
    );
    expect(hasQuery(queryClient, queryKeys.devices.groups("b"))).toBe(true);
  });

  it("invalidates the list once the delete settles, on success and on failure", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA, deviceB]);
    devicesRepository.delete
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("boom"));

    const { result } = renderHook(() => useDeleteDevice(), {
      wrapper: createWrapper(queryClient),
    });

    await act(() => result.current.mutateAsync(deviceA));
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(true);

    // Reset the flag so the failure path has to set it again.
    act(() => {
      queryClient.setQueryData(queryKeys.devices.list(), [deviceB]);
    });
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(false);

    act(() => result.current.mutate(deviceB));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(true);
    expect(listIds(queryClient)).toEqual(["b"]);
  });

  it("waits for the last overlapping delete before invalidating the list", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [
      deviceA,
      deviceB,
      deviceC,
    ]);
    let finishA!: () => void;
    let finishB!: () => void;
    devicesRepository.delete
      .mockImplementationOnce(
        () => new Promise<void>((done) => (finishA = done)),
      )
      .mockImplementationOnce(
        () => new Promise<void>((done) => (finishB = done)),
      );

    const { result } = renderHook(
      () => ({ first: useDeleteDevice(), second: useDeleteDevice() }),
      { wrapper: createWrapper(queryClient) },
    );

    act(() => result.current.first.mutate(deviceA));
    act(() => result.current.second.mutate(deviceB));
    await waitFor(() => expect(listIds(queryClient)).toEqual(["c"]));

    // B settles first while A is still in flight: no refetch yet, or a stale
    // server list could bring A back.
    await act(async () => finishB());
    await waitFor(() => expect(result.current.second.isSuccess).toBe(true));
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(false);

    await act(async () => finishA());
    await waitFor(() => expect(result.current.first.isSuccess).toBe(true));
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(true);
  });

  it("refetches a mounted list after the delete settles", async () => {
    devicesRepository.list
      .mockResolvedValueOnce([deviceA, deviceB])
      .mockResolvedValueOnce([deviceA]);
    devicesRepository.delete.mockResolvedValue(undefined);

    const { result } = renderHook(
      () => ({ list: useDevicesList(), remove: useDeleteDevice() }),
      { wrapper: createWrapper(queryClient) },
    );
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));

    await act(() => result.current.remove.mutateAsync(deviceB));

    await waitFor(() =>
      expect(devicesRepository.list).toHaveBeenCalledTimes(2),
    );
    await waitFor(() => expect(result.current.list.data).toEqual([deviceA]));
  });
});

describe("useConnectDevice", () => {
  it("asks the repository to connect and returns its answer", async () => {
    devicesRepository.connect.mockResolvedValue({
      id: "a",
      status: "CONNECTING",
    });

    const { result } = renderHook(() => useConnectDevice(), {
      wrapper: createWrapper(queryClient),
    });

    let returned: unknown;
    await act(async () => {
      returned = await result.current.mutateAsync("a");
    });

    expect(devicesRepository.connect).toHaveBeenCalledWith("a");
    expect(returned).toEqual({ id: "a", status: "CONNECTING" });
  });

  it("routes a failure to the error handler", async () => {
    const failure = new Error("offline");
    devicesRepository.connect.mockRejectedValue(failure);

    const { result } = renderHook(() => useConnectDevice(), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current.mutate("a"));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(handleErrorMock).toHaveBeenCalledWith(failure);
  });
});

describe("useDisconnectDevice", () => {
  it("invalidates the returned device's detail and the list", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA, deviceB]);
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    queryClient.setQueryData(queryKeys.devices.detail("b"), deviceB);
    devicesRepository.disconnect.mockResolvedValue({
      id: "b",
      status: "DISCONNECTED",
    });

    const { result } = renderHook(() => useDisconnectDevice(), {
      wrapper: createWrapper(queryClient),
    });

    await act(() => result.current.mutateAsync("b"));

    expect(devicesRepository.disconnect).toHaveBeenCalledWith("b");
    expect(isInvalidated(queryClient, queryKeys.devices.detail("b"))).toBe(
      true,
    );
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(true);
    expect(isInvalidated(queryClient, queryKeys.devices.detail("a"))).toBe(
      false,
    );
  });

  it("targets the id the server returned, not the one that was sent", async () => {
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    queryClient.setQueryData(queryKeys.devices.detail("b"), deviceB);
    devicesRepository.disconnect.mockResolvedValue({
      id: "a",
      status: "DISCONNECTED",
    });

    const { result } = renderHook(() => useDisconnectDevice(), {
      wrapper: createWrapper(queryClient),
    });

    await act(() => result.current.mutateAsync("b"));

    expect(isInvalidated(queryClient, queryKeys.devices.detail("a"))).toBe(
      true,
    );
    expect(isInvalidated(queryClient, queryKeys.devices.detail("b"))).toBe(
      false,
    );
  });

  it("routes a failure to the error handler without invalidating anything", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA]);
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    const failure = new Error("boom");
    devicesRepository.disconnect.mockRejectedValue(failure);

    const { result } = renderHook(() => useDisconnectDevice(), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current.mutate("a"));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(handleErrorMock).toHaveBeenCalledWith(failure);
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(false);
    expect(isInvalidated(queryClient, queryKeys.devices.detail("a"))).toBe(
      false,
    );
  });
});

describe("the confirmed status of a disconnect or an unlink", () => {
  it("shows nothing new until the server answers, then its status", async () => {
    const online = makeDevice("a", { status: "CONNECTED" });
    queryClient.setQueryData(queryKeys.devices.detail("a"), online);
    const answer = deferred<{ id: string; status: "DISCONNECTED" }>();
    devicesRepository.disconnect.mockReturnValue(answer.promise);

    const { result } = renderHook(() => useDisconnectDevice(), {
      wrapper: createWrapper(queryClient),
    });
    act(() => result.current.mutate("a"));

    await waitFor(() => expect(result.current.isPending).toBe(true));
    expect(
      queryClient.getQueryData<Device>(queryKeys.devices.detail("a"))?.status,
    ).toBe("CONNECTED");

    await act(async () => answer.resolve({ id: "a", status: "DISCONNECTED" }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(
      queryClient.getQueryData<Device>(queryKeys.devices.detail("a"))?.status,
    ).toBe("DISCONNECTED");
  });

  it("keeps the old status when the server refuses", async () => {
    const online = makeDevice("a", { status: "CONNECTED" });
    queryClient.setQueryData(queryKeys.devices.detail("a"), online);
    devicesRepository.unlink.mockRejectedValue(new Error("boom"));

    const { result } = renderHook(() => useUnlinkDevice(), {
      wrapper: createWrapper(queryClient),
    });
    act(() => result.current.mutate("a"));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(queryClient.getQueryData(queryKeys.devices.detail("a"))).toBe(
      online,
    );
  });

  it("leaves a device of Meta's APIs as it is", async () => {
    const official = makeOfficialDevice({ id: "a" });
    queryClient.setQueryData(queryKeys.devices.detail("a"), official);
    devicesRepository.disconnect.mockResolvedValue({
      id: "a",
      status: "DISCONNECTED",
    });

    const { result } = renderHook(() => useDisconnectDevice(), {
      wrapper: createWrapper(queryClient),
    });
    await act(() => result.current.mutateAsync("a"));

    expect(
      queryClient.getQueryData<Device>(queryKeys.devices.detail("a"))?.status,
    ).toBe("ACTIVE");
  });
});

describe("useRenameDevice", () => {
  it("stores the renamed device and invalidates the list", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA]);
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    const renamed = makeDevice("a", { name: "Suporte" });
    devicesRepository.rename.mockResolvedValue(renamed);

    const { result } = renderHook(() => useRenameDevice("a"), {
      wrapper: createWrapper(queryClient),
    });
    await act(() => result.current.mutateAsync("Suporte"));

    expect(devicesRepository.rename).toHaveBeenCalledWith("a", "Suporte");
    expect(queryClient.getQueryData(queryKeys.devices.detail("a"))).toEqual(
      renamed,
    );
    expect(isInvalidated(queryClient, queryKeys.devices.detail("a"))).toBe(
      false,
    );
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(true);
  });

  it("drops a poll that was under way, which would bring the old name back", async () => {
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA, deviceB]);
    const poll = deferred<Device>();
    void queryClient
      .fetchQuery({
        queryKey: queryKeys.devices.detail("a"),
        queryFn: () => poll.promise,
      })
      .catch(() => undefined);
    const renamed = makeDevice("a", { name: "Suporte" });
    devicesRepository.rename.mockResolvedValue(renamed);

    const { result } = renderHook(() => useRenameDevice("a"), {
      wrapper: createWrapper(queryClient),
    });
    await act(() => result.current.mutateAsync("Suporte"));
    await act(async () => poll.resolve(deviceA));

    expect(queryClient.getQueryData(queryKeys.devices.detail("a"))).toEqual(
      renamed,
    );
    expect(
      queryClient
        .getQueryData<Device[]>(queryKeys.devices.list())
        ?.map((device) => device.name),
    ).toEqual(["Suporte", "Device b"]);
  });

  it("leaves a taken name to the field, without the error toast", async () => {
    const taken = new AppError("taken", ErrorCodes.DEVICE_NAME_TAKEN, 409);
    devicesRepository.rename.mockRejectedValue(taken);

    const { result } = renderHook(() => useRenameDevice("a"), {
      wrapper: createWrapper(queryClient),
    });
    act(() => result.current.mutate("Device b"));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBe(taken);
    expect(handleErrorMock).not.toHaveBeenCalled();
  });

  it("routes a failure to the error handler and keeps the saved name", async () => {
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    const failure = new Error("DEVICE_NAME_TAKEN");
    devicesRepository.rename.mockRejectedValue(failure);

    const { result } = renderHook(() => useRenameDevice("a"), {
      wrapper: createWrapper(queryClient),
    });
    act(() => result.current.mutate("Suporte"));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(handleErrorMock).toHaveBeenCalledWith(failure);
    expect(queryClient.getQueryData(queryKeys.devices.detail("a"))).toBe(
      deviceA,
    );
  });
});

describe("useDeviceQr", () => {
  const pendingQr: DeviceQr = { status: "QR_PENDING", qr: "qr-payload" };

  it("does not fetch while disabled", () => {
    const { result } = renderHook(() => useDeviceQr("a", false), {
      wrapper: createWrapper(queryClient),
    });

    expect(result.current.fetchStatus).toBe("idle");
    expect(devicesRepository.getQr).not.toHaveBeenCalled();
  });

  it("does not fetch for an empty id even when enabled", () => {
    const { result } = renderHook(() => useDeviceQr("", true), {
      wrapper: createWrapper(queryClient),
    });

    expect(result.current.fetchStatus).toBe("idle");
    expect(devicesRepository.getQr).not.toHaveBeenCalled();
  });

  it("fetches the pairing QR when enabled", async () => {
    devicesRepository.getQr.mockResolvedValue(pendingQr);

    const { result } = renderHook(() => useDeviceQr("a", true), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.data).toEqual(pendingQr));
    expect(devicesRepository.getQr).toHaveBeenCalledWith(
      "a",
      expect.any(AbortSignal),
    );
  });

  it("starts fetching once it becomes enabled", async () => {
    devicesRepository.getQr.mockResolvedValue(pendingQr);

    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useDeviceQr("a", enabled),
      { wrapper: createWrapper(queryClient), initialProps: { enabled: false } },
    );
    expect(devicesRepository.getQr).not.toHaveBeenCalled();

    rerender({ enabled: true });

    await waitFor(() => expect(result.current.data).toEqual(pendingQr));
  });

  it("drops the cached QR as soon as nothing observes it", async () => {
    devicesRepository.getQr.mockResolvedValue(pendingQr);

    const { result, unmount } = renderHook(() => useDeviceQr("a", true), {
      wrapper: createWrapper(queryClient),
    });
    await waitFor(() => expect(result.current.data).toEqual(pendingQr));
    expect(hasQuery(queryClient, queryKeys.devices.qr("a", 0))).toBe(true);

    unmount();

    await waitFor(() =>
      expect(hasQuery(queryClient, queryKeys.devices.qr("a", 0))).toBe(false),
    );
  });

  describe("polling", () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("polls the QR every 3 seconds while enabled", async () => {
      devicesRepository.getQr.mockResolvedValue(pendingQr);

      renderHook(() => useDeviceQr("a", true), {
        wrapper: createWrapper(queryClient),
      });
      await waitFor(() =>
        expect(devicesRepository.getQr).toHaveBeenCalledTimes(1),
      );

      await act(() => vi.advanceTimersByTimeAsync(3_000));
      await waitFor(() =>
        expect(devicesRepository.getQr).toHaveBeenCalledTimes(2),
      );

      await act(() => vi.advanceTimersByTimeAsync(3_000));
      await waitFor(() =>
        expect(devicesRepository.getQr).toHaveBeenCalledTimes(3),
      );
    });

    it("stops polling once disabled", async () => {
      devicesRepository.getQr.mockResolvedValue(pendingQr);

      const { rerender } = renderHook(
        ({ enabled }: { enabled: boolean }) => useDeviceQr("a", enabled),
        {
          wrapper: createWrapper(queryClient),
          initialProps: { enabled: true },
        },
      );
      await waitFor(() =>
        expect(devicesRepository.getQr).toHaveBeenCalledTimes(1),
      );

      rerender({ enabled: false });
      await act(() => vi.advanceTimersByTimeAsync(10_000));

      expect(devicesRepository.getQr).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["connected", { status: "CONNECTED", qr: null }],
      ["stopped", { status: "NEEDS_OPERATOR", qr: null }],
    ] as const)(
      "stops polling once the pairing ended (%s)",
      async (_name, answer: DeviceQr) => {
        devicesRepository.getQr
          .mockResolvedValueOnce(pendingQr)
          .mockResolvedValue(answer);

        renderHook(() => useDeviceQr("a", true), {
          wrapper: createWrapper(queryClient),
        });
        await act(() => vi.advanceTimersByTimeAsync(3_000));
        await waitFor(() =>
          expect(devicesRepository.getQr).toHaveBeenCalledTimes(2),
        );

        await act(() => vi.advanceTimersByTimeAsync(15_000));
        expect(devicesRepository.getQr).toHaveBeenCalledTimes(2);
      },
    );

    it("stops polling when the status cannot be read", async () => {
      devicesRepository.getQr.mockRejectedValue(new Error("offline"));

      renderHook(() => useDeviceQr("a", true), {
        wrapper: createWrapper(queryClient),
      });
      await waitFor(() =>
        expect(devicesRepository.getQr).toHaveBeenCalledTimes(1),
      );

      await act(() => vi.advanceTimersByTimeAsync(15_000));
      expect(devicesRepository.getQr).toHaveBeenCalledTimes(1);
    });

    it("polls again for a new attempt", async () => {
      devicesRepository.getQr.mockResolvedValue({
        status: "NEEDS_OPERATOR",
        qr: null,
      });
      const { rerender } = renderHook(
        ({ attempt }: { attempt: number }) => useDeviceQr("a", true, attempt),
        { wrapper: createWrapper(queryClient), initialProps: { attempt: 0 } },
      );
      await waitFor(() =>
        expect(devicesRepository.getQr).toHaveBeenCalledTimes(1),
      );

      devicesRepository.getQr.mockResolvedValue(pendingQr);
      rerender({ attempt: 1 });
      await waitFor(() =>
        expect(devicesRepository.getQr).toHaveBeenCalledTimes(2),
      );
      await act(() => vi.advanceTimersByTimeAsync(3_000));
      await waitFor(() =>
        expect(devicesRepository.getQr).toHaveBeenCalledTimes(3),
      );
    });
  });
});

describe("useDeviceGroups", () => {
  const groups: DeviceGroup[] = [{ jid: "123@g.us", name: "Equipe" }];

  it("does not fetch unless enabled", () => {
    const { result } = renderHook(() => useDeviceGroups("a", false), {
      wrapper: createWrapper(queryClient),
    });

    expect(result.current.fetchStatus).toBe("idle");
    expect(devicesRepository.listGroups).not.toHaveBeenCalled();
  });

  it("does not fetch for an empty id even when enabled", () => {
    const { result } = renderHook(() => useDeviceGroups("", true), {
      wrapper: createWrapper(queryClient),
    });

    expect(result.current.fetchStatus).toBe("idle");
    expect(devicesRepository.listGroups).not.toHaveBeenCalled();
  });

  it("loads the device's groups when enabled", async () => {
    devicesRepository.listGroups.mockResolvedValue(groups);

    const { result } = renderHook(() => useDeviceGroups("a", true), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.data).toEqual(groups));
    expect(devicesRepository.listGroups).toHaveBeenCalledWith(
      "a",
      expect.any(AbortSignal),
    );
  });

  it("fails fast without retrying even when the client retries by default", async () => {
    // A client that DOES retry, so the hook's own `retry: false` is what is
    // being exercised (the shared test client disables retries globally).
    const retryingClient = createQueryClient({ retry: 2, retryDelay: 0 });
    devicesRepository.listGroups.mockRejectedValue(new Error("DEVICE_OFFLINE"));
    devicesRepository.getById.mockRejectedValue(new Error("flaky"));

    const { result } = renderHook(
      () => ({
        groups: useDeviceGroups("a", true),
        control: useDeviceDetail("a"),
      }),
      { wrapper: createWrapper(retryingClient) },
    );

    await waitFor(() => expect(result.current.groups.isError).toBe(true));
    expect(devicesRepository.listGroups).toHaveBeenCalledTimes(1);

    // Control: a query without the override is retried by this client.
    await waitFor(() => expect(result.current.control.isError).toBe(true));
    expect(devicesRepository.getById).toHaveBeenCalledTimes(3);

    retryingClient.clear();
  });
});

describe("useUpdateDeviceWebhooks", () => {
  it("stores the returned device in the detail cache and invalidates the list", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA]);
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    const updated = makeDevice("a", {
      webhooks: { ...deviceA.webhooks, onConnect: "https://hooks.test/c" },
    });
    devicesRepository.updateWebhooks.mockResolvedValue(updated);

    const { result } = renderHook(() => useUpdateDeviceWebhooks("a"), {
      wrapper: createWrapper(queryClient),
    });

    await act(() =>
      result.current.mutateAsync({ onConnect: "https://hooks.test/c" }),
    );

    expect(devicesRepository.updateWebhooks).toHaveBeenCalledWith("a", {
      onConnect: "https://hooks.test/c",
    });
    expect(queryClient.getQueryData(queryKeys.devices.detail("a"))).toEqual(
      updated,
    );
    // Written, not invalidated: no refetch round-trip for data we just got.
    expect(isInvalidated(queryClient, queryKeys.devices.detail("a"))).toBe(
      false,
    );
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(true);
  });

  it("routes a failure to the error handler and keeps the cached detail", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA]);
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    const failure = new Error("VALIDATION_ERROR");
    devicesRepository.updateWebhooks.mockRejectedValue(failure);

    const { result } = renderHook(() => useUpdateDeviceWebhooks("a"), {
      wrapper: createWrapper(queryClient),
    });

    act(() => result.current.mutate({ onSend: "not-a-url" }));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(handleErrorMock).toHaveBeenCalledWith(failure);
    expect(queryClient.getQueryData(queryKeys.devices.detail("a"))).toBe(
      deviceA,
    );
    expect(isInvalidated(queryClient, queryKeys.devices.list())).toBe(false);
  });
});

describe("useRefreshDeviceProfile", () => {
  it("asks for the refresh and stores the device that is refreshing", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), [deviceA, deviceB]);
    queryClient.setQueryData(queryKeys.devices.detail("a"), deviceA);
    const refreshing = makeDevice("a", {
      profile: { ...deviceA.profile, refreshing: true },
    });
    devicesRepository.refreshProfile.mockResolvedValue(refreshing);

    const { result } = renderHook(() => useRefreshDeviceProfile("a"), {
      wrapper: createWrapper(queryClient),
    });
    await act(() => result.current.mutateAsync());

    expect(devicesRepository.refreshProfile).toHaveBeenCalledWith("a");
    expect(queryClient.getQueryData(queryKeys.devices.detail("a"))).toEqual(
      refreshing,
    );
    expect(
      queryClient.getQueryData<Device[]>(queryKeys.devices.list()),
    ).toEqual([refreshing, deviceB]);
  });

  it("hands a failure to the error handler", async () => {
    const error = new AppError("nope", ErrorCodes.DEVICE_NOT_FOUND, 404);
    devicesRepository.refreshProfile.mockRejectedValue(error);

    const { result } = renderHook(() => useRefreshDeviceProfile("a"), {
      wrapper: createWrapper(queryClient),
    });
    await act(() => result.current.mutateAsync().catch(() => undefined));

    expect(handleErrorMock).toHaveBeenCalledWith(error);
  });
});

describe("useDeviceDetail live", () => {
  function liveWrapper(listeners: LiveEventsListener[]) {
    const Inner = createWrapper(queryClient);
    const live = {
      subscribe: (listener: LiveEventsListener) => {
        listeners.push(listener);
        return () => undefined;
      },
    };
    return function Wrapper({ children }: { children: ReactNode }) {
      return (
        <LiveEventsContext.Provider value={live}>
          <Inner>{children}</Inner>
        </LiveEventsContext.Provider>
      );
    };
  }

  it("reads the device again when the stream says it changed", async () => {
    const listeners: LiveEventsListener[] = [];
    devicesRepository.getById.mockResolvedValue(deviceA);
    renderHook(() => useDeviceDetail("a"), {
      wrapper: liveWrapper(listeners),
    });
    await waitFor(() =>
      expect(devicesRepository.getById).toHaveBeenCalledTimes(1),
    );

    const withPhoto = makeDevice("a", { avatarUrl: "/devices/a/avatar?v=1" });
    devicesRepository.getById.mockResolvedValue(withPhoto);
    act(() => {
      for (const listener of listeners) {
        listener.onEvent?.({
          type: "device.updated",
          deviceId: "b",
          chatId: null,
          messageId: null,
        });
      }
    });
    expect(devicesRepository.getById).toHaveBeenCalledTimes(1);

    act(() => {
      for (const listener of listeners) {
        listener.onEvent?.({
          type: "device.updated",
          deviceId: "a",
          chatId: null,
          messageId: null,
        });
      }
    });
    await waitFor(() =>
      expect(queryClient.getQueryData(queryKeys.devices.detail("a"))).toEqual(
        withPhoto,
      ),
    );
  });
});

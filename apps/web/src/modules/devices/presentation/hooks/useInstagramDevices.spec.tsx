import { type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mocked } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { queryKeys } from "@/core/query/queryKeys";
import { makeInstagramDevice } from "@/test/factories";
import type { DeviceRepository } from "@/modules/devices/domain/repositories/DeviceRepository";
import {
  useInstagramSetup,
  useRegisterInstagramDevice,
  useUpdateInstagramToken,
} from "./useInstagramDevices";

const { devicesRepository, handleErrorMock } = vi.hoisted(() => ({
  devicesRepository: {
    getInstagramSetup: vi.fn(),
    registerInstagram: vi.fn(),
    updateInstagramToken: vi.fn(),
  } as unknown as Mocked<DeviceRepository>,
  handleErrorMock: vi.fn(),
}));

vi.mock("@/core/di/repositories", () => ({
  repositories: { devices: devicesRepository },
}));
vi.mock("@/core/query/useErrorHandler", () => ({
  useErrorHandler: () => ({ handleError: handleErrorMock }),
}));

let queryClient: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.resetAllMocks();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

const INPUT = {
  name: "Loja",
  instagramId: "1784140000",
  token: "t".repeat(30),
};

describe("useInstagramSetup", () => {
  it("only asks while enabled", async () => {
    devicesRepository.getInstagramSetup.mockResolvedValue({
      enabled: true,
      callbackUrl: "https://x/api/instagram/webhook",
      verifyToken: "v",
      fields: ["messages"],
      login: null,
      instagramLogin: null,
    });
    const { result, rerender } = renderHook(
      ({ enabled }) => useInstagramSetup(enabled),
      { wrapper, initialProps: { enabled: false } },
    );
    expect(devicesRepository.getInstagramSetup).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await waitFor(() => expect(result.current.data?.enabled).toBe(true));
  });
});

describe("useRegisterInstagramDevice", () => {
  it("refreshes the list, also after an error", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), []);
    devicesRepository.registerInstagram.mockRejectedValue(
      new AppError("no", ErrorCodes.INSTAGRAM_TOKEN_INVALID, 422),
    );
    const { result } = renderHook(() => useRegisterInstagramDevice(), {
      wrapper,
    });
    await act(() => result.current.mutateAsync(INPUT).catch(() => undefined));

    expect(handleErrorMock).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryState(queryKeys.devices.list())?.isInvalidated,
    ).toBe(true);
  });

  it("leaves an outcome nobody knows to whoever registers", async () => {
    devicesRepository.registerInstagram.mockRejectedValue(
      new AppError("timeout", "NETWORK_ERROR", 0),
    );
    const { result } = renderHook(() => useRegisterInstagramDevice(), {
      wrapper,
    });
    await act(() => result.current.mutateAsync(INPUT).catch(() => undefined));
    expect(handleErrorMock).not.toHaveBeenCalled();
  });
});

describe("useUpdateInstagramToken", () => {
  it("writes the device it answers into its detail", async () => {
    const device = makeInstagramDevice({ status: "ACTIVE" });
    devicesRepository.updateInstagramToken.mockResolvedValue(device);
    const { result } = renderHook(() => useUpdateInstagramToken("i1"), {
      wrapper,
    });
    await act(() => result.current.mutateAsync("n".repeat(30)));

    expect(devicesRepository.updateInstagramToken).toHaveBeenCalledWith(
      "i1",
      "n".repeat(30),
    );
    expect(queryClient.getQueryData(queryKeys.devices.detail("i1"))).toEqual(
      device,
    );
  });
});

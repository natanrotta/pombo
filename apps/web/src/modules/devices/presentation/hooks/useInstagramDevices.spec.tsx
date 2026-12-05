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
  useSignupInstagramDevice,
  useUpdateInstagramToken,
} from "./useInstagramDevices";

const { devicesRepository, handleErrorMock } = vi.hoisted(() => ({
  devicesRepository: {
    getInstagramSetup: vi.fn(),
    signupInstagram: vi.fn(),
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
  signupId: "4b0e5c1e-8f9a-4d3b-9c2e-1a2b3c4d5e6f",
};

describe("useInstagramSetup", () => {
  it("only asks while enabled", async () => {
    devicesRepository.getInstagramSetup.mockResolvedValue({
      enabled: true,
      callbackUrl: "https://x/api/instagram/webhook",
      verifyToken: "v",
      fields: ["messages"],
      login: null,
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

describe("useSignupInstagramDevice", () => {
  it("refreshes the list also after an error, and leaves the failure to its caller", async () => {
    queryClient.setQueryData(queryKeys.devices.list(), []);
    const refusal = new AppError("no", ErrorCodes.INSTAGRAM_TOKEN_INVALID, 422);
    devicesRepository.signupInstagram.mockRejectedValue(refusal);
    const { result } = renderHook(() => useSignupInstagramDevice(), {
      wrapper,
    });
    await act(() =>
      expect(result.current.mutateAsync(INPUT)).rejects.toBe(refusal),
    );

    // The connect modal says it in its own step: no toast.
    expect(handleErrorMock).not.toHaveBeenCalled();
    expect(
      queryClient.getQueryState(queryKeys.devices.list())?.isInvalidated,
    ).toBe(true);
  });
});

describe("useUpdateInstagramToken", () => {
  it("sends the new login and writes the device it answers into its detail", async () => {
    const device = makeInstagramDevice({ status: "ACTIVE" });
    devicesRepository.updateInstagramToken.mockResolvedValue(device);
    const { result } = renderHook(() => useUpdateInstagramToken("i1"), {
      wrapper,
    });
    await act(() => result.current.mutateAsync("the-code"));

    expect(devicesRepository.updateInstagramToken).toHaveBeenCalledWith(
      "i1",
      "the-code",
    );
    expect(queryClient.getQueryData(queryKeys.devices.detail("i1"))).toEqual(
      device,
    );
  });
});

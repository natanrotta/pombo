import { useMemo } from "react";
import { useDevicesList, type InstagramDevice } from "@/modules/devices";

const isInstagram = (device: { type: string }): device is InstagramDevice =>
  device.type === "INSTAGRAM";

/** The Instagram accounts of the account, out of the list of devices. */
export function useInstagramAccounts() {
  const devicesQuery = useDevicesList();
  const accounts = useMemo(
    () => (devicesQuery.data ?? []).filter(isInstagram),
    [devicesQuery.data],
  );
  return {
    accounts,
    isLoading: devicesQuery.isLoading,
    isError: devicesQuery.isError,
    refetch: devicesQuery.refetch,
  };
}

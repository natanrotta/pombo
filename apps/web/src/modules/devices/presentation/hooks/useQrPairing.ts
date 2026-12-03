import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import type { DeviceStatus } from "@/modules/devices/domain/entities/Device";
import {
  useConnectDevice,
  useDeviceQr,
  useRefreshDevice,
} from "@/modules/devices/presentation/hooks/useDevices";

/** While the session is in one of these, there is something to wait for. */
const IN_PROGRESS = new Set<DeviceStatus>([
  "CONNECTING",
  "QR_PENDING",
  "CONNECTED",
]);

/**
 * - `starting`: the connect was asked and not answered yet.
 * - `waiting`: the session runs; `qrDataUrl` has the code once there is one.
 * - `connected`: the phone read it, or the saved pairing came back.
 * - `stopped`: the session ended before connecting (expired, refused).
 * - `failed`: the connect or the status could not be had.
 * - `gatewayDisabled`: WhatsApp is switched off on this server; no retry.
 */
export type QrPairingState =
  | "starting"
  | "waiting"
  | "connected"
  | "stopped"
  | "failed"
  | "gatewayDisabled";

/**
 * Connects a WhatsApp session while `isActive`: fires `connect` once, then
 * polls its status and QR (every 3 s, `useDeviceQr`) and draws the QR. Each
 * activation starts a new attempt, which never sees the answers of the one
 * before. The device's caches are refreshed when it connects or stops.
 */
export function useQrPairing(deviceId: string, isActive: boolean) {
  const refreshDevice = useRefreshDevice();
  const { mutate: connectMutate } = useConnectDevice();

  // `started` only after the API accepted the connect: before it, the status is
  // still the old one and would look like a pairing that ended.
  const [phase, setPhase] = useState<
    "starting" | "started" | "failed" | "gatewayDisabled"
  >("starting");
  const [attempt, setAttempt] = useState(0);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const connectStartedRef = useRef(false);
  /** Once connected, it stays so for this activation, whatever comes later:
   *  the poll stops and a later status never brings the QR back. */
  const [hasConnected, setHasConnected] = useState(false);

  const qrQuery = useDeviceQr(
    deviceId,
    isActive && phase === "started" && !hasConnected,
    attempt,
  );
  const status = phase === "started" ? qrQuery.data?.status : undefined;
  const hasStopped = status !== undefined && !IN_PROGRESS.has(status);

  const start = useCallback(() => {
    setPhase("starting");
    setHasConnected(false);
    setAttempt((current) => current + 1);
    connectStartedRef.current = true;
    connectMutate(deviceId, {
      onSuccess: () => setPhase("started"),
      // The mutation's onError already toasts.
      onError: (error) => {
        const gatewayDisabled =
          error instanceof AppError &&
          error.code === ErrorCodes.WA_GATEWAY_DISABLED;
        setPhase(gatewayDisabled ? "gatewayDisabled" : "failed");
      },
    });
  }, [connectMutate, deviceId]);

  // Connect exactly once per activation; forget everything when it ends.
  useEffect(() => {
    if (!isActive) {
      connectStartedRef.current = false;
      setHasConnected(false);
      setQrDataUrl(null);
      setPhase("starting");
      return;
    }
    if (connectStartedRef.current) return;
    start();
  }, [isActive, start]);

  // Whatever happened here, the screens behind show the result.
  useEffect(() => {
    if (hasStopped) refreshDevice(deviceId);
  }, [hasStopped, deviceId, refreshDevice]);

  useEffect(() => {
    if (status !== "CONNECTED" || hasConnected) return;
    setHasConnected(true);
    refreshDevice(deviceId);
  }, [status, hasConnected, deviceId, refreshDevice]);

  // Draw the live QR string whenever it rotates.
  const qr = qrQuery.data?.qr ?? null;
  useEffect(() => {
    if (!qr) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(qr, { width: 240, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [qr]);

  const { refetch } = qrQuery;
  const checkNow = useCallback(() => void refetch(), [refetch]);

  const state: QrPairingState =
    phase === "gatewayDisabled"
      ? "gatewayDisabled"
      : hasConnected || status === "CONNECTED"
        ? "connected"
        : phase === "failed" || qrQuery.isError
          ? "failed"
          : hasStopped
            ? "stopped"
            : phase === "starting"
              ? "starting"
              : "waiting";

  return {
    state,
    /** The QR as an image, while there is one to read. */
    qrDataUrl: state === "waiting" ? qrDataUrl : null,
    /** A new attempt, after `failed` or `stopped`. */
    retry: start,
    /** Asks for the status now instead of at the next poll. */
    checkNow,
  };
}

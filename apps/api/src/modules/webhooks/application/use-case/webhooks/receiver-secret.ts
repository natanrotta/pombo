import type { DeviceWebhookHook } from "@pingo/shared-types";
import {
  receiveSecretContext,
  waitingSecretContext,
} from "@modules/devices/domain/entity/device.entity";
import type { AnyDevice } from "@modules/devices/domain/entity/official-device.entity";

/** The sealed secret that the receiver of this hook gave, if any, with the
 *  context it opens under. */
export function sealedReceiverSecretOf(
  device: AnyDevice,
  hook: DeviceWebhookHook,
): { context: string; secret: string } | null {
  const sealed = (context: string, secret: string | null) =>
    secret ? { context, secret } : null;
  switch (hook) {
    case "onReceive":
      return sealed(
        receiveSecretContext(device.id),
        device.sealedReceiveSecret,
      );
    case "onWaiting":
      return sealed(
        waitingSecretContext(device.id),
        device.sealedWaitingSecret,
      );
    default:
      return null;
  }
}

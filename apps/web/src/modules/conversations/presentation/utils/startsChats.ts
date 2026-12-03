import { canSendNow, type Device } from "@/modules/devices";

/** Where a number starts a conversation: WhatsApp, by QR code or official,
 *  connected now. Instagram has no numbers. */
export const startsChats = (
  device: Pick<Device, "type" | "status">,
): boolean =>
  (device.type === "WHATSAPP" || device.type === "WHATSAPP_OFFICIAL") &&
  canSendNow(device);

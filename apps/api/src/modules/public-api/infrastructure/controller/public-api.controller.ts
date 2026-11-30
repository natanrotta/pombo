import { randomUUID } from "node:crypto";
import { Request, Response } from "express";
import { container } from "tsyringe";
import { canUseDevice } from "@modules/account/domain/entity/api-token.entity";
import {
  DownloadMediaUseCase,
  ListChatsUseCase,
  ListMessagesUseCase,
  MarkChatReadUseCase,
  SearchMessagesUseCase,
} from "@modules/conversations/application/use-case/conversations";
import { ListDevicesUseCase } from "@modules/devices/application/use-case/devices";
import { GetDeviceUpdatesUseCase } from "@modules/events/application/use-case/events";
import type { GetUpdatesQuery } from "@modules/events/application/dto/device-updates.dto";
import {
  type MediaBody,
  toMediaMessage,
} from "@modules/messaging/application/dto/message.dto";
import {
  GetMessageStatusUseCase,
  SendMessageUseCase,
} from "@modules/messaging/application/use-case/messages";
import type { SendRecipient } from "@modules/messaging/application/use-case/messages/send-message.use-case";
import type { MediaMessageType } from "@modules/messaging/domain/value-object/message-type";
import type { OutgoingMessage } from "@modules/messaging/domain/value-object/outgoing-content";
import { requireAccess } from "../middleware/api-token-auth.middleware";

/**
 * The `/api/v1` surface, for integrations with a `pgo_` token. It only calls the
 * same use cases as the dashboard and MCP, within what the token allows. The
 * scope and the device are checked by the route (`requireApiScope`).
 */
export class PublicApiController {
  async listDevices(req: Request, res: Response): Promise<Response> {
    const access = requireAccess(req);
    const useCase = container.resolve(ListDevicesUseCase);
    const devices = await useCase.execute(access.accountId);
    // Public projection — no webhook config or internal settings.
    const data = devices
      .filter((device) => canUseDevice(access, device.id))
      .map((device) => ({
        id: device.id,
        type: device.type,
        name: device.name,
        identifier: device.identifier,
        status: device.status,
        statusReason: device.statusReason,
        ...(device.type === "WHATSAPP"
          ? {
              outreachPausedUntil: device.outreachPausedUntil,
              lastConnectedAt: device.lastConnectedAt,
            }
          : {}),
        createdAt: device.createdAt,
      }));
    return res.status(200).json({ ok: true, data });
  }

  async getUpdates(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = this.target(req);
    // A long poll whose client left would keep querying until its deadline.
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    const data = await container
      .resolve(GetDeviceUpdatesUseCase)
      .execute(
        accountId,
        deviceId,
        req.query as unknown as GetUpdatesQuery,
        gone.signal,
      );
    return res.status(200).json({ ok: true, data });
  }

  async listChats(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = this.target(req);
    const data = await container
      .resolve(ListChatsUseCase)
      .execute(accountId, deviceId, req.body);
    return res.status(200).json({ ok: true, data });
  }

  async listMessages(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = this.target(req);
    const data = await container
      .resolve(ListMessagesUseCase)
      .execute(accountId, deviceId, req.body);
    return res.status(200).json({ ok: true, data });
  }

  async searchMessages(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = this.target(req);
    const data = await container
      .resolve(SearchMessagesUseCase)
      .execute(accountId, deviceId, req.body);
    return res.status(200).json({ ok: true, data });
  }

  async markRead(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = this.target(req);
    const data = await container
      .resolve(MarkChatReadUseCase)
      .execute(
        accountId,
        deviceId,
        req.body.chatJid,
        requireAccess(req).allowedRecipients,
      );
    return res.status(200).json({ ok: true, data });
  }

  async downloadMedia(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceId } = this.target(req);
    const { messageId } = req.params as { messageId: string };
    const media = await container
      .resolve(DownloadMediaUseCase)
      .execute(accountId, deviceId, messageId);
    return res
      .status(200)
      .set({
        // A stranger chose the type and the name: both travel as data, and the
        // body is always an opaque download.
        "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "X-Media-Type": encodeURIComponent(media.mimeType),
        "X-Media-Name": encodeURIComponent(media.fileName ?? ""),
      })
      .send(media.data);
  }

  async getMessageStatus(req: Request, res: Response): Promise<Response> {
    const { accountId, deviceIds } = requireAccess(req);
    const { id } = req.params as { id: string };
    const data = await container
      .resolve(GetMessageStatusUseCase)
      .execute(accountId, id, deviceIds);
    return res.status(200).json({ ok: true, data });
  }

  async sendText(req: Request, res: Response): Promise<Response> {
    const { phone, message } = req.body;
    return this.enqueue(req, res, { phone }, { type: "text", text: message });
  }

  async sendToChat(req: Request, res: Response): Promise<Response> {
    const { chatJid, message, quotedMessageId } = req.body;
    return this.enqueue(
      req,
      res,
      { chatJid },
      { type: "text", text: message, quotedMessageId },
    );
  }

  sendImage = (req: Request, res: Response): Promise<Response> =>
    this.sendMedia(req, res, "image");
  sendAudio = (req: Request, res: Response): Promise<Response> =>
    this.sendMedia(req, res, "audio");
  sendVideo = (req: Request, res: Response): Promise<Response> =>
    this.sendMedia(req, res, "video");
  sendDocument = (req: Request, res: Response): Promise<Response> =>
    this.sendMedia(req, res, "document");

  private async sendMedia(
    req: Request,
    res: Response,
    type: MediaMessageType,
  ): Promise<Response> {
    const { phone, ...body } = req.body as MediaBody & { phone: string };
    return this.enqueue(req, res, { phone }, toMediaMessage(type, body));
  }

  private async enqueue(
    req: Request,
    res: Response,
    recipient: SendRecipient,
    message: OutgoingMessage,
  ): Promise<Response> {
    const { accountId, deviceId } = this.target(req);
    const data = await container.resolve(SendMessageUseCase).execute({
      accountId,
      deviceId,
      recipient,
      message,
      // Optional here. Without one, a repeated request is a second message.
      idempotencyKey: req.header("idempotency-key")?.trim() || randomUUID(),
      source: "api",
      allowedRecipients: requireAccess(req).allowedRecipients,
      allowMediaUrls: requireAccess(req).allowMediaUrls,
    });
    return res.status(202).json({ ok: true, data });
  }

  private target(req: Request): { accountId: string; deviceId: string } {
    const { deviceId } = req.params as { deviceId: string };
    return { accountId: requireAccess(req).accountId, deviceId };
  }
}

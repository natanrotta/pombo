import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { container } from "tsyringe";
import {
  CHANNEL_CAPABILITIES,
  type SentMessageResponseDTO,
} from "@pingo/shared-types";
import { streamDownload } from "@core/http/helpers/file-transfer";
import { canUseDevice } from "@modules/account/domain/entity/api-token.entity";
import {
  DeleteMessageUseCase,
  type DeleteScope,
  GetSentMessageUseCase,
  ResendMessageUseCase,
  MarkChannelChatReadUseCase,
  ReactToMessageUseCase,
  SendChannelMessageUseCase,
} from "@modules/conversations/application/use-case/channel-messages";
import {
  ListChatsUseCase,
  ListMessagesUseCase,
  SearchMessagesUseCase,
} from "@modules/conversations/application/use-case/conversations";
import { ReadMediaUseCase } from "@modules/conversations/application/use-case/media";
import { ListDevicesUseCase } from "@modules/devices/application/use-case/devices";
import type { GetUpdatesQuery } from "@modules/events/application/dto/device-updates.dto";
import { GetDeviceUpdatesUseCase } from "@modules/events/application/use-case/events";
import type { SendPublicMessageDTO } from "@modules/public-api/application/dto/public-message.dto";
import { ListTemplatesUseCase } from "@modules/whatsapp-official/application/use-case/templates";
import { requireAccess } from "../middleware/api-token-auth.middleware";
import { deviceOf } from "../middleware/require-device.middleware";

/** Optional: without one, a repeated request is a second message. */
const idempotencyKeyOf = (req: Request): string =>
  req.header("idempotency-key")?.trim() || randomUUID();

/**
 * `/api/v1`, for integrations with a `pgo_` token: one surface for every
 * channel. The route checks the scope and loads the device (`requireDevice`);
 * this only calls the use cases the dashboard and the MCP call, within what the
 * token allows.
 */
export class PublicApiController {
  async listDevices(req: Request, res: Response): Promise<Response> {
    const access = requireAccess(req);
    const devices = await container
      .resolve(ListDevicesUseCase)
      .execute(access.accountId);
    // No webhook config or internal settings.
    const data = devices
      .filter((device) => canUseDevice(access, device.id))
      .map((device) => ({
        id: device.id,
        type: device.type,
        name: device.name,
        identifier: device.identifier,
        status: device.status,
        statusReason: device.statusReason,
        capabilities: CHANNEL_CAPABILITIES[device.type],
        ...(device.type === "WHATSAPP" && {
          outreachPausedUntil: device.outreachPausedUntil,
          lastConnectedAt: device.lastConnectedAt,
        }),
        createdAt: device.createdAt,
      }));
    return res.status(200).json({ ok: true, data });
  }

  async getUpdates(req: Request, res: Response): Promise<Response> {
    const { accountId } = requireAccess(req);
    // A long poll whose client left would keep querying until its deadline.
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    const data = await container
      .resolve(GetDeviceUpdatesUseCase)
      .execute(
        accountId,
        deviceOf(res).id,
        req.query as unknown as GetUpdatesQuery,
        gone.signal,
      );
    return res.status(200).json({ ok: true, data });
  }

  async listChats(req: Request, res: Response): Promise<Response> {
    const device = deviceOf(res);
    const data = await container
      .resolve(ListChatsUseCase)
      .execute(requireAccess(req).accountId, device.id, req.body, device.type);
    return res.status(200).json({ ok: true, data });
  }

  async listMessages(req: Request, res: Response): Promise<Response> {
    const data = await container
      .resolve(ListMessagesUseCase)
      .execute(requireAccess(req).accountId, deviceOf(res).id, req.body);
    return res.status(200).json({ ok: true, data });
  }

  async searchMessages(req: Request, res: Response): Promise<Response> {
    const device = deviceOf(res);
    const data = await container
      .resolve(SearchMessagesUseCase)
      .execute(requireAccess(req).accountId, device.id, req.body, device.type);
    return res.status(200).json({ ok: true, data });
  }

  /** The other side sees the ticks: the token's limits apply. */
  async markRead(req: Request, res: Response): Promise<Response> {
    const { accountId, allowedRecipients, recipientRule } = requireAccess(req);
    const data = await container
      .resolve(MarkChannelChatReadUseCase)
      .execute(accountId, deviceOf(res).id, req.body, {
        allowedRecipients,
        recipientRule,
      });
    return res.status(200).json({ ok: true, data });
  }

  /** 202: queued, not delivered. `GET …/messages/:id` says where it is. */
  async send(req: Request, res: Response): Promise<Response> {
    const access = requireAccess(req);
    const body = req.body as SendPublicMessageDTO;
    const sent = await container.resolve(SendChannelMessageUseCase).execute({
      accountId: access.accountId,
      deviceId: deviceOf(res).id,
      to: body.to,
      message: body.message,
      replyToMessageId: body.replyToMessageId,
      lastMessageId: body.lastMessageId,
      idempotencyKey: idempotencyKeyOf(req),
      source: "api",
      allowedRecipients: access.allowedRecipients,
      recipientRule: access.recipientRule,
      allowMediaUrls: access.allowMediaUrls,
    });
    const data: SentMessageResponseDTO = {
      messageId: sent.messageId,
      status: sent.status,
      chatId: sent.chatId ?? null,
      recipient: sent.recipient ?? null,
    };
    return res.status(202).json({ ok: true, data });
  }

  /** A message that failed, sent again as a new one. */
  async resend(req: Request, res: Response): Promise<Response> {
    const access = requireAccess(req);
    const { messageId } = req.params as { messageId: string };
    const sent = await container.resolve(ResendMessageUseCase).execute({
      accountId: access.accountId,
      deviceId: deviceOf(res).id,
      messageId,
      idempotencyKey: idempotencyKeyOf(req),
      source: "api",
      allowedRecipients: access.allowedRecipients,
      recipientRule: access.recipientRule,
    });
    const data: SentMessageResponseDTO = {
      messageId: sent.messageId,
      status: sent.status,
      chatId: sent.chatId ?? null,
      recipient: sent.recipient ?? null,
    };
    return res.status(202).json({ ok: true, data });
  }

  async getMessage(req: Request, res: Response): Promise<Response> {
    const { messageId } = req.params as { messageId: string };
    const data = await container
      .resolve(GetSentMessageUseCase)
      .execute(requireAccess(req).accountId, deviceOf(res).id, messageId);
    return res.status(200).json({ ok: true, data });
  }

  async deleteMessage(req: Request, res: Response): Promise<Response> {
    const { accountId, allowedRecipients, recipientRule } = requireAccess(req);
    const { messageId } = req.params as { messageId: string };
    const scope = (req.query as { for: DeleteScope }).for;
    const sent = await container.resolve(DeleteMessageUseCase).execute({
      accountId,
      deviceId: deviceOf(res).id,
      messageId,
      scope,
      allowedRecipients,
      recipientRule,
      source: "api",
      idempotencyKey: idempotencyKeyOf(req),
    });
    if (!sent) return res.status(204).send();
    // For everyone: queued like a send, followed by GET …/messages/:id.
    const data: SentMessageResponseDTO = {
      messageId: sent.messageId,
      status: sent.status,
      chatId: sent.chatId ?? null,
      recipient: sent.recipient ?? null,
    };
    return res.status(202).json({ ok: true, data });
  }

  async react(req: Request, res: Response): Promise<Response> {
    const access = requireAccess(req);
    const { messageId } = req.params as { messageId: string };
    const sent = await container.resolve(ReactToMessageUseCase).execute({
      accountId: access.accountId,
      deviceId: deviceOf(res).id,
      messageId,
      emoji: (req.body as { emoji: string }).emoji,
      idempotencyKey: idempotencyKeyOf(req),
      source: "api",
      allowedRecipients: access.allowedRecipients,
      recipientRule: access.recipientRule,
    });
    const data: SentMessageResponseDTO = {
      messageId: sent.messageId,
      status: sent.status,
      chatId: sent.chatId ?? null,
      recipient: sent.recipient ?? null,
    };
    return res.status(202).json({ ok: true, data });
  }

  /** The bytes of a message's file, through the API (the stored copy, or the
   *  channel's while it has none): always a download, whatever the sender
   *  said it is. */
  async downloadMedia(req: Request, res: Response): Promise<void> {
    const { messageId } = req.params as { messageId: string };
    const read = await container
      .resolve(ReadMediaUseCase)
      .byMessage(requireAccess(req).accountId, deviceOf(res).id, messageId);
    // The sender chose the type: it travels as data, never as Content-Type.
    res.set("X-Media-Type", encodeURIComponent(read.mimeType));
    await streamDownload(res, read);
  }

  async listTemplates(req: Request, res: Response): Promise<Response> {
    const data = await container
      .resolve(ListTemplatesUseCase)
      .execute(requireAccess(req).accountId, deviceOf(res).id);
    return res.status(200).json({ ok: true, data });
  }
}

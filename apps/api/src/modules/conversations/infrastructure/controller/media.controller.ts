import type { Request, Response } from "express";
import { container } from "tsyringe";
import {
  type MediaRead,
  ReadMediaUseCase,
} from "@modules/conversations/application/use-case/media";
import {
  baseMimeType,
  isInlineType,
} from "@modules/conversations/domain/value-object/media-file";

type FileRead = Extract<MediaRead, { kind: "file" }>;

const disposition = (kind: "inline" | "attachment", fileName: string | null) =>
  `${kind}; filename*=UTF-8''${encodeURIComponent(fileName ?? "media")}`;

/**
 * Writes a file that a stranger sent. Only a type that runs nothing is shown
 * as itself; anything else is an opaque download, whatever it claims to be.
 */
export function streamMedia(
  res: Response,
  file: FileRead,
  inline: boolean,
): void {
  const show = inline && isInlineType(file.mimeType);
  res.status(200).set({
    "Content-Type": show
      ? baseMimeType(file.mimeType)
      : "application/octet-stream",
    "Content-Disposition": disposition(
      show ? "inline" : "attachment",
      file.fileName,
    ),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });
  file.body.on("error", () => res.destroy());
  file.body.pipe(res);
}

/** `GET /media/:id` and the photos of the chats. A stored file is a redirect
 *  to a link of the storage that expires in minutes. */
export class MediaController {
  async read(req: Request, res: Response): Promise<void> {
    const { id } = req.params as { id: string };
    const read = await container
      .resolve(ReadMediaUseCase)
      .execute(req.auth.accountId, id);
    this.send(res, read);
  }

  async avatar(req: Request, res: Response): Promise<void> {
    const { chatId } = req.params as { chatId: string };
    const read = await container
      .resolve(ReadMediaUseCase)
      .avatar(req.auth.accountId, chatId);
    this.send(res, read);
  }

  private send(res: Response, read: MediaRead): void {
    if (read.kind === "file") return streamMedia(res, read, true);
    res.set("Cache-Control", "private, no-store").redirect(302, read.url);
  }
}

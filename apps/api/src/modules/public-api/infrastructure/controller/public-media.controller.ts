import type { Request, Response } from "express";
import { container } from "tsyringe";
import { readUpload } from "@core/http/helpers/file-transfer";
import { UploadMediaUseCase } from "@modules/conversations/application/use-case/uploads";
import { requireAccess } from "../middleware/api-token-auth.middleware";

/**
 * `POST /media`: the body is the file itself (`Content-Type`, `Content-Length`,
 * and `X-File-Name` URL-encoded if it has a name). Any device of the account
 * sends it, for 24 h, with `media: { id }`.
 */
export class PublicMediaController {
  async upload(req: Request, res: Response): Promise<Response> {
    const file = readUpload(req);
    const data = await container
      .resolve(UploadMediaUseCase)
      .execute(requireAccess(req).accountId, {
        body: file.body,
        contentType: file.contentType,
        // Without the header there is no name, not a made-up one.
        fileName: req.header("x-file-name") ? file.fileName : null,
        sizeBytes: file.sizeBytes,
      });
    return res.status(201).json({ ok: true, data });
  }
}

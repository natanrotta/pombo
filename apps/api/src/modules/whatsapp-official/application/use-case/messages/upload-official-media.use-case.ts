import type { Readable } from "node:stream";
import { inject, injectable } from "tsyringe";
import {
  OFFICIAL_MEDIA,
  type OfficialMediaUploadDTO,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import { mediaTypeOf } from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

export interface UploadOfficialMediaInput {
  body: Readable;
  contentType: string;
  fileName: string;
  sizeBytes: number;
}

/** Hands a file to Meta, which keeps it for 30 days. It passes through, and
 *  Pingo never stores it. */
@injectable()
export class UploadOfficialMediaUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    { body, contentType, fileName, sizeBytes }: UploadOfficialMediaInput,
  ): Promise<OfficialMediaUploadDTO> {
    const credentials = await this.official.credentials(accountId, deviceId);
    const media = mediaTypeOf(contentType);
    if (!media) {
      throw new BadRequestError(
        "This type of file cannot be sent",
        undefined,
        ErrorCodes.FILE_INVALID_TYPE,
      );
    }
    const { type, mimeType } = media;
    if (!Number.isInteger(sizeBytes) || sizeBytes < 1) {
      throw new BadRequestError(
        "The file is empty, or its size is not known",
        undefined,
        ErrorCodes.FILE_REQUIRED,
      );
    }
    if (sizeBytes > OFFICIAL_MEDIA[type].maxBytes) {
      throw new BadRequestError(
        "The file is too large",
        undefined,
        ErrorCodes.MEDIA_TOO_LARGE,
      );
    }
    const mediaId = await this.official.call(credentials, (token) =>
      this.meta.uploadMedia(token, credentials.phoneNumberId, {
        body,
        mimeType,
        fileName,
        sizeBytes,
      }),
    );
    return { mediaId, type, mimeType, fileName, sizeBytes };
  }
}

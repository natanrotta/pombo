import type { Readable } from "node:stream";
import { inject, injectable } from "tsyringe";
import {
  OFFICIAL_MEDIA,
  type OfficialMediaUploadDTO,
} from "@pingo/shared-types";
import { DI_TOKENS } from "@core/container/tokens";
import { OfficialMetaService } from "@modules/whatsapp-official/application/service/official-meta.service";
import type { IMetaCloudApi } from "@modules/whatsapp-official/domain/provider/meta-cloud-api.interface";
import {
  mediaTypeOf,
  officialMediaRef,
} from "@modules/whatsapp-official/domain/value-object/official-outgoing";
import { BadRequestError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { IContentCipher } from "@shared/provider/content-cipher.interface";
import { LimitPerKey } from "@shared/util/limit-per-key";

export interface UploadOfficialMediaInput {
  body: Readable;
  contentType: string;
  fileName: string;
  sizeBytes: number;
}

/** At once, in each process. Each one holds a connection of ours and one of
 *  Meta's for minutes, and one account must not take them all. */
const MAX_UPLOADS = 3;
const uploads = new LimitPerKey(MAX_UPLOADS, "Too many uploads at once");

/** Hands a file to Meta, which keeps it for 30 days. It passes through, and
 *  Pingo never stores it, nor a row about it: the id it answers with is
 *  Meta's, signed for this device, which is what lets only it send the file. */
@injectable()
export class UploadOfficialMediaUseCase {
  constructor(
    @inject(DI_TOKENS.OfficialMetaService)
    private readonly official: OfficialMetaService,
    @inject(DI_TOKENS.MetaCloudApi)
    private readonly meta: IMetaCloudApi,
    @inject(DI_TOKENS.SecretCipher)
    private readonly cipher: IContentCipher,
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
    const mediaId = await uploads.run(accountId, () =>
      this.official.call(credentials, (token) =>
        this.meta.uploadMedia(token, credentials.phoneNumberId, {
          body,
          mimeType,
          fileName,
          sizeBytes,
        }),
      ),
    );
    return {
      mediaId: officialMediaRef(
        (value) => this.cipher.fingerprint(value),
        deviceId,
        mediaId,
      ),
      type,
      mimeType,
      fileName,
      sizeBytes,
    };
  }
}

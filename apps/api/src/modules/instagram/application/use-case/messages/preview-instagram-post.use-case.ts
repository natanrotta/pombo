import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { InstagramApiService } from "@modules/instagram/application/service/instagram-api.service";
import type {
  IInstagramGraphApi,
  InstagramAccess,
  InstagramPostMedia,
} from "@modules/instagram/domain/provider/instagram-graph-api.interface";
import { InstagramApiError } from "@modules/instagram/domain/value-object/instagram-error";
import { isPicture } from "@modules/instagram/domain/value-object/instagram-preview";
import { GoneError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import type { MemoCache, MemoCacheOptions } from "@shared/util/memo-cache";
import type { InstagramMediaDownload } from "./download-instagram-media.use-case";

/**
 * The picture of a post that a comment or a mention is about: of the post
 * itself, or of its video. Read only: a refusal of Meta's (a story that
 * expired, a post Meta does not show to this account) says nothing about the
 * device, so it does not go through `InstagramApiService.call`.
 *
 * Every bubble on screen asks for its post: which picture a post has (or that
 * it has none) is kept for a few minutes per device (`POST_PICTURES`), and
 * bubbles that ask at once share one question to Meta. The picture itself is
 * fetched each time, as Meta's CDN serves it.
 */
@injectable()
export class PreviewInstagramPostUseCase {
  constructor(
    @inject(DI_TOKENS.InstagramApiService)
    private readonly instagram: InstagramApiService,
    @inject(DI_TOKENS.InstagramGraphApi)
    private readonly graph: IInstagramGraphApi,
    @inject(DI_TOKENS.InstagramPostPictures)
    private readonly pictures: MemoCache<string | null>,
  ) {}

  async execute(
    accountId: string,
    deviceId: string,
    mediaId: string,
  ): Promise<InstagramMediaDownload> {
    const credentials = await this.instagram.credentials(accountId, deviceId);
    if (credentials.token === null) throw unavailable();
    const access: InstagramAccess = {
      instagramId: credentials.instagramId,
      api: credentials.api,
      token: credentials.token,
    };
    // The device was checked above: it is the account's. Its id keys the
    // cache, so no other device sees what this one's token can read.
    const url = await this.pictures.get(`${deviceId}:${mediaId}`, async () => {
      const media = await this.find(access, mediaId);
      return media && pictureOf(media);
    });
    if (!url) throw unavailable();
    try {
      const { body, mimeType } = await this.graph.download(url);
      if (!isPicture(mimeType)) {
        body.destroy();
        throw unavailable();
      }
      return { body, fileName: null, mimeType };
    } catch (error) {
      if (error instanceof InstagramApiError) throw unavailable();
      throw error;
    }
  }

  /** A post of the account, or else one that mentions it. Null when Meta
   *  shows neither. */
  private async find(
    access: InstagramAccess,
    mediaId: string,
  ): Promise<InstagramPostMedia | null> {
    try {
      return await this.graph.media(access, mediaId);
    } catch (error) {
      if (!(error instanceof InstagramApiError)) throw error;
    }
    try {
      return await this.graph.mentionedMedia(access, mediaId);
    } catch (error) {
      if (error instanceof InstagramApiError) return null;
      throw error;
    }
  }
}

/** Meta's answer about a post changes little, and its CDN URLs last longer. */
export const POST_PICTURES: MemoCacheOptions = {
  ttlMs: 5 * 60_000,
  maxEntries: 1_000,
};

/** A video shows its thumbnail; an album, its first picture when Meta says. */
const pictureOf = ({
  mediaType,
  mediaUrl,
  thumbnailUrl,
}: InstagramPostMedia): string | null =>
  mediaType === "VIDEO"
    ? (thumbnailUrl ?? null)
    : (mediaUrl ?? thumbnailUrl ?? null);

const unavailable = (): GoneError =>
  new GoneError(
    "The media is no longer available",
    undefined,
    ErrorCodes.MEDIA_UNAVAILABLE,
  );

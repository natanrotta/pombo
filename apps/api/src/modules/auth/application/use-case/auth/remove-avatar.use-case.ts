import { injectable, inject } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IUserRepository } from "@modules/user/domain/repository/user-repository.interface";
import { User } from "@modules/user/domain/entity/user.entity";
import { IStorageProvider } from "@shared/provider/storage-provider.interface";
import { ILoggerProvider } from "@shared/provider/logger-provider.interface";
import { MeResponseDTO } from "../../dto/auth.dto";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { safeS3DeleteByKey } from "@shared/util/safe-s3-delete";
import { AuthProfileBuilder } from "@modules/auth/application/service/auth-profile.builder";
import { ownAvatarKey } from "@modules/auth/application/service/avatar-key";

/** Removes the user's photo; the panel then shows the initials. */
@injectable()
export class RemoveAvatarUseCase {
  constructor(
    @inject(DI_TOKENS.UserRepository)
    private readonly userRepository: IUserRepository,
    @inject(DI_TOKENS.StorageProvider)
    private readonly storageProvider: IStorageProvider,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
    @inject(DI_TOKENS.AuthProfileBuilder)
    private readonly profileBuilder: AuthProfileBuilder,
  ) {}

  async execute(userId: string): Promise<MeResponseDTO> {
    const user = await this.findUser(userId);
    const readUrl = user.avatarUrl;
    if (!readUrl) return this.profileBuilder.buildProfile(user);

    // Cleared only while the photo is still the one read above: a photo
    // uploaded in between stays, and so does its file.
    const cleared = await this.userRepository.clearAvatarUrlIf(userId, readUrl);
    if (!cleared) {
      return this.profileBuilder.buildProfile(await this.findUser(userId));
    }

    // The row first, the file after: a failed delete leaves only an orphan
    // object. A Google picture URL is not ours to delete.
    const key = ownAvatarKey(userId, readUrl);
    if (key) {
      await safeS3DeleteByKey(key, this.storageProvider, this.logger, {
        userId,
      });
    }

    return this.profileBuilder.buildProfile(cleared);
  }

  private async findUser(userId: string): Promise<User> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundError(
        "User not found",
        undefined,
        ErrorCodes.USER_NOT_FOUND,
      );
    }
    return user;
  }
}

import type { DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import { IPasswordResetTokenRepository } from "@modules/auth/domain/repository/password-reset-token-repository.interface";
import { IEmailVerificationPinRepository } from "@modules/auth/domain/repository/email-verification-pin-repository.interface";
import { IDevUserRepository } from "@modules/auth/domain/repository/dev-user-repository.interface";
import { PrismaDevUserRepository } from "@modules/auth/infrastructure/repository/prisma-dev-user-repository";
import { PrismaPasswordResetTokenRepository } from "@modules/auth/infrastructure/repository/prisma-password-reset-token-repository";
import { PrismaEmailVerificationPinRepository } from "@modules/auth/infrastructure/repository/prisma-email-verification-pin-repository";
import { AuthProfileBuilder } from "@modules/auth/application/service/auth-profile.builder";

/**
 * DI wiring for the auth domain (sign-in/up, password reset, email-pin
 * verification). The auth middleware / auth-cookies helper stay in the HTTP
 * chassis (core), not here — they are cross-cutting.
 */
export function registerAuthModule(container: DependencyContainer): void {
  container.registerSingleton<IPasswordResetTokenRepository>(
    DI_TOKENS.PasswordResetTokenRepository,
    PrismaPasswordResetTokenRepository,
  );
  container.registerSingleton<IEmailVerificationPinRepository>(
    DI_TOKENS.EmailVerificationPinRepository,
    PrismaEmailVerificationPinRepository,
  );
  container.registerSingleton<IDevUserRepository>(
    DI_TOKENS.DevUserRepository,
    PrismaDevUserRepository,
  );
  // Application service owned by this module — registered here, not in the
  // composition root, so `core/` never has to know a module's internals.
  container.registerSingleton<AuthProfileBuilder>(
    DI_TOKENS.AuthProfileBuilder,
    AuthProfileBuilder,
  );
}

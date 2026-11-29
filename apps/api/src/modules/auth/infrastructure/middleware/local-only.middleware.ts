import { NextFunction, Request, Response } from "express";
import { env } from "@core/config";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";

const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOCAL_HOST_HEADER = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/** What a proxy or a tunnel adds. The dev server's own proxy adds none. */
const FORWARDING_HEADERS = [
  "forwarded",
  "via",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
];

/**
 * Guards the passwordless `/dev` routes on every request, on top of their
 * conditional mount in `core/http/routes`. It answers 404, as if they did not
 * exist, unless all of these hold:
 *
 * - `NODE_ENV=local` and `DEV_QUICK_LOGIN_ENABLED=true`;
 * - the connection comes from this machine, because the API listens on every
 *   network interface. It reads the socket: `req.ip` follows `X-Forwarded-For`,
 *   which any client can send. So it does not work with the API in Docker;
 * - the raw `Host` header is local, or a page could reach the API through DNS
 *   rebinding. (`req.hostname` follows `X-Forwarded-Host`.)
 * - nothing forwarded the request. A tunnel to the dev server runs on this
 *   machine and rewrites `Host`, so every visitor from the internet would pass
 *   the two checks above. It is a net, not a permission to open a tunnel: one
 *   that adds no header still gets through.
 */
export function localOnlyMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const allowed =
    env.NODE_ENV === "local" &&
    env.DEV_QUICK_LOGIN_ENABLED &&
    LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? "") &&
    LOCAL_HOST_HEADER.test(req.headers.host ?? "") &&
    !FORWARDING_HEADERS.some((header) => header in req.headers);

  if (!allowed) {
    throw new NotFoundError("Not found", undefined, ErrorCodes.NOT_FOUND);
  }
  next();
}

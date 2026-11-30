import { ROUTE_PATHS } from "@/app/router/RoutePaths";

/** The templates of one device. */
export const templatesPath = (deviceId: string): string =>
  `${ROUTE_PATHS.templates}?device=${encodeURIComponent(deviceId)}`;

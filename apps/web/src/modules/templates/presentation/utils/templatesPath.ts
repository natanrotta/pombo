import { ROUTE_PATHS } from "@/app/router/RoutePaths";

/** The search param of Modelos that filters by an official device. */
export const TEMPLATES_DEVICE_PARAM = "device";

/** The templates of one device. */
export const templatesPath = (deviceId: string): string =>
  `${ROUTE_PATHS.templates}?${TEMPLATES_DEVICE_PARAM}=${encodeURIComponent(deviceId)}`;

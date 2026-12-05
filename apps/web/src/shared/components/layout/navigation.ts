import { matchPath } from "react-router-dom";
import {
  FiCode,
  FiFileText,
  FiMessageCircle,
  FiSmartphone,
  FiUsers,
} from "@/shared/components/icons";
import type { IconType } from "@/shared/components/icons";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";

export interface NavigationItem {
  id: "inbox" | "contacts" | "devices" | "templates" | "api";
  labelKey: string;
  to: string;
  icon: IconType;
  /** Wears the dot when a chat of the account has a message not read. */
  showsUnread?: boolean;
}

/** The rail and the bottom navigation, in this order. Settings is in the
 *  account menu; the Sandbox is a tab of each device. */
export const navigationItems: NavigationItem[] = [
  {
    id: "inbox",
    labelKey: "nav.inbox",
    to: ROUTE_PATHS.inbox,
    icon: FiMessageCircle,
    showsUnread: true,
  },
  {
    id: "contacts",
    labelKey: "nav.contacts",
    to: ROUTE_PATHS.contacts,
    icon: FiUsers,
  },
  {
    id: "devices",
    labelKey: "nav.devices",
    to: ROUTE_PATHS.devices,
    icon: FiSmartphone,
  },
  {
    id: "templates",
    labelKey: "nav.templates",
    to: ROUTE_PATHS.templates,
    icon: FiFileText,
  },
  { id: "api", labelKey: "nav.api", to: ROUTE_PATHS.api, icon: FiCode },
];

/** The item of the page on screen, or -1. A prefix match: `/devices` stays
 *  active on `/devices/:id`. */
export function activeNavigationIndex(pathname: string): number {
  return navigationItems.findIndex(
    ({ to }) => matchPath({ path: to, end: false }, pathname) !== null,
  );
}

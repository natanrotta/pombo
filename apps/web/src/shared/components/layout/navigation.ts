import {
  FiCheckSquare,
  FiCode,
  FiFileText,
  FiInbox,
  FiMessageCircle,
  FiSend,
  FiSliders,
  FiSmartphone,
} from "@/shared/components/icons";
import type { IconType } from "@/shared/components/icons";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";

export interface NavigationItem {
  labelKey: string;
  to: string;
  icon: IconType;
}

/** A group of nav items: `main` at the top of the rail, `footer` at the bottom.
 *  The bottom nav renders them all flat. Both mark an item active with
 *  `NavLink`'s default prefix match (`/devices` stays active on `/devices/:id`)
 *  — pass `end` if an item ever becomes a prefix of another. */
export interface NavigationSection {
  id: "main" | "footer";
  items: NavigationItem[];
}

export const navigationSections: NavigationSection[] = [
  {
    id: "main",
    items: [
      { labelKey: "nav.devices", to: ROUTE_PATHS.devices, icon: FiSmartphone },
      { labelKey: "nav.inbox", to: ROUTE_PATHS.inbox, icon: FiInbox },
      {
        labelKey: "nav.interactions",
        to: ROUTE_PATHS.interactions,
        icon: FiMessageCircle,
      },
      {
        labelKey: "nav.templates",
        to: ROUTE_PATHS.templates,
        icon: FiFileText,
      },
      {
        labelKey: "nav.approvals",
        to: ROUTE_PATHS.approvals,
        icon: FiCheckSquare,
      },
      { labelKey: "nav.sandbox", to: ROUTE_PATHS.sandbox, icon: FiSend },
      { labelKey: "nav.api", to: ROUTE_PATHS.api, icon: FiCode },
    ],
  },
  {
    id: "footer",
    items: [
      { labelKey: "nav.profile", to: ROUTE_PATHS.profile, icon: FiSliders },
    ],
  },
];

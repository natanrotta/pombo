import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import type { MetaErrorAction } from "@pingo/shared-types";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { templatesPath } from "@/modules/templates";

/** What the button of a failed message does.
 *  @param chooseTemplate must be stable */
export function useMessageErrorAction(
  deviceId: string,
  chooseTemplate: () => void,
) {
  const navigate = useNavigate();
  return useCallback(
    (action: MetaErrorAction) => {
      switch (action) {
        case "choose_template":
          return chooseTemplate();
        case "sync_templates":
          return navigate(templatesPath(deviceId));
        case "update_token":
        case "open_device":
          return navigate(ROUTE_PATHS.deviceDetail.replace(":id", deviceId));
      }
    },
    [chooseTemplate, deviceId, navigate],
  );
}

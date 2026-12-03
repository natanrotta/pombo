import { ROUTE_PATHS } from "@/app/router/RoutePaths";

/** The search param of a device's Sandbox that chooses a template. */
export const SANDBOX_TEMPLATE_PARAM = "template";

/** What the link to the Sandbox carries besides the URL: the values typed in
 *  the template's preview, which would be lost otherwise. */
export interface SandboxTemplateState {
  templateVariables: Record<string, string>;
}

/** A device's Sandbox, with a template chosen to test. */
export const sandboxTemplatePath = (
  deviceId: string,
  templateId: string,
): string =>
  `${ROUTE_PATHS.deviceDetail.replace(":id", encodeURIComponent(deviceId))}?tab=sandbox&${SANDBOX_TEMPLATE_PARAM}=${encodeURIComponent(templateId)}`;

/** The values of the router's state, when it has them: anything else (another
 *  screen's state, a reload) is none. */
export function sandboxTemplateVariables(
  state: unknown,
): Record<string, string> {
  if (typeof state !== "object" || state === null) return {};
  const variables = (state as Partial<SandboxTemplateState>).templateVariables;
  if (typeof variables !== "object" || variables === null) return {};
  return Object.fromEntries(
    Object.entries(variables).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

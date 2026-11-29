/** The clients the guide covers. Their names are brands, so they are not
 *  translated; the steps are, under `guide.<id>` in the `settings` namespace. */
export const GUIDE_CLIENTS = [
  { id: "claudeCode", name: "Claude Code" },
  { id: "openbot", name: "OpenBot" },
  { id: "n8n", name: "n8n" },
  { id: "rest", name: "REST" },
] as const;

export type GuideClient = (typeof GUIDE_CLIENTS)[number]["id"];

/** Where the user puts their own token. Never a real one. */
const TOKEN = "pgo_YOUR_TOKEN";

/**
 * What to paste in each client.
 *
 * @param apiUrl absolute base of the API, e.g. `https://pingo.example.com/api`
 */
export function guideSnippet(client: GuideClient, apiUrl: string): string {
  switch (client) {
    case "claudeCode":
      return `claude mcp add --transport http pingo ${apiUrl}/mcp --header "Authorization: Bearer ${TOKEN}"`;
    case "openbot":
    case "n8n":
      return `URL: ${apiUrl}/mcp\nAuthorization: Bearer ${TOKEN}`;
    case "rest":
      return `curl ${apiUrl}/v1/devices -H "Authorization: Bearer ${TOKEN}"`;
  }
}

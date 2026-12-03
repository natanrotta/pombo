import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ApiTokenDTO } from "@pingo/shared-types";
import { makeOfficialDevice, makeWhatsAppDevice } from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const repositories = vi.hoisted(() => ({
  account: {
    listApiTokens: vi.fn(),
    createApiToken: vi.fn(),
    revokeApiToken: vi.fn(),
    getApiUsage: vi.fn(),
  },
  devices: { list: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const download = vi.hoisted(() => ({ downloadJson: vi.fn() }));
vi.mock("@/shared/utils/download", () => download);

const { ApiPage } = await import("./ApiPage");

const { account, devices } = repositories;
const ORIGIN = window.location.origin;
const MCP_URL = `${ORIGIN}/api/mcp`;
const REST_URL = `${ORIGIN}/api/v1`;
const SECRET = "pgo_0123456789abcdef0123456789abcdef01234567";
/** No other tool's name on the screen (D7): only the API and the MCP. */
const DENY = /n8n|openbot|zapier|make\.com|\bmake\b|claude|executor/i;
/** The same in every text the web can show. "make" is an English verb there,
 *  so only the capitalized name counts; Postman is the collection's format. */
const LOCALE_DENY = [
  /n8n|openbot|zapier|make\.com|claude|executor/i,
  /\bMake\b/,
];
const LOCALES = import.meta.glob<Record<string, unknown>>(
  "../../../../shared/i18n/locales/*/*.json",
  { eager: true, import: "default" },
);
/** What Conectar shows of the token until it is revealed. */
const MASKED = `Bearer pgo_0123${"•".repeat(12)}`;

const token = (overrides: Partial<ApiTokenDTO> = {}): ApiTokenDTO => ({
  id: "t1",
  name: "Agente",
  scopes: ["read", "send"],
  deviceIds: ["d1"],
  allowedRecipients: [],
  recipientRule: "known",
  allowMediaUrls: false,
  prefix: "pgo_abcd…wxyz",
  createdAt: "2026-12-01T10:00:00.000Z",
  lastUsedAt: "2026-12-01T16:41:00.000Z",
  ...overrides,
});

const rowOf = (name: string) =>
  screen
    .getAllByRole("row")
    .find(
      (row) =>
        row.getAttribute("data-cy") === "data-table-row" &&
        row.textContent?.includes(name),
    ) as HTMLElement;

const hourly = Array.from({ length: 24 }, (_, i) => (i === 23 ? 18_204 : 0));

beforeEach(() => {
  vi.resetAllMocks();
  devices.list.mockResolvedValue([
    makeWhatsAppDevice({ id: "d1", name: "Vendas" }),
    makeOfficialDevice({ id: "o1", name: "Loja" }),
  ]);
  account.getApiUsage.mockResolvedValue({ requests24h: 18_204, hourly });
  account.listApiTokens.mockResolvedValue([
    token(),
    token({
      id: "t2",
      name: "Leitor",
      scopes: ["read"],
      deviceIds: ["o1"],
      lastUsedAt: null,
    }),
  ]);
});

describe("ApiPage", () => {
  it("shows that the API answers, its latency, the MCP URL and the 24 h requests", async () => {
    renderWithProviders(<ApiPage />);
    const card = await screen.findByRole("region", { name: "Estado da API" });
    await within(card).findByText("Operacional");
    expect(within(card).getByText(/^Latência \d+ ms$/)).toBeInTheDocument();
    expect(within(card).getByText(MCP_URL)).toBeInTheDocument();
    expect(within(card).getByText("18.204")).toBeInTheDocument();
    expect(
      within(card).getByRole("img", {
        name: "Requisições por hora nas últimas 24 horas",
      }),
    ).toBeInTheDocument();
    expect(
      within(card).getByRole("button", { name: "Copiar URL do MCP" }),
    ).toBeInTheDocument();
  });

  it("says so when the API does not answer", async () => {
    account.getApiUsage.mockRejectedValue(new Error("down"));
    renderWithProviders(<ApiPage />);
    const card = await screen.findByRole("region", { name: "Estado da API" });
    expect(await within(card).findByText("Sem resposta")).toBeInTheDocument();
    expect(within(card).queryByText(/Latência/)).not.toBeInTheDocument();
  });

  it("lists each token with its device, permissions, rule and use", async () => {
    renderWithProviders(<ApiPage />);
    await screen.findByRole("table", { name: "Tokens de acesso" });
    await waitFor(() => expect(rowOf("Agente")).toHaveTextContent("Vendas"));
    const agent = rowOf("Agente");
    expect(agent).toHaveTextContent("pgo_abcd…wxyz");
    expect(agent).toHaveTextContent("Ler");
    expect(agent).toHaveTextContent("Enviar");
    expect(agent).toHaveTextContent("Envia só para quem já conversou");
    expect(agent).toHaveTextContent("Em uso");
    const reader = rowOf("Leitor");
    expect(reader).toHaveTextContent("Loja");
    expect(reader).toHaveTextContent("Sem uso");
    // A token that cannot send has no rule to show.
    expect(reader).not.toHaveTextContent("Envia");
  });

  it("creates a token for one device, shows its value once, and fills Conectar", async () => {
    account.listApiTokens.mockResolvedValue([]);
    account.createApiToken.mockResolvedValue({
      token: SECRET,
      apiToken: token({ id: "t9", name: "Integração" }),
    });
    renderWithProviders(<ApiPage />);

    await userEvent.click(
      await screen.findByRole("button", { name: "Criar token" }),
    );
    const form = await screen.findByRole("dialog", { name: "Novo token" });
    const submit = within(form).getByRole("button", { name: "Criar token" });
    expect(submit).toBeDisabled();
    await userEvent.type(within(form).getByLabelText("Nome"), "Integração");
    await userEvent.click(
      within(form).getByRole("checkbox", { name: /Enviar/ }),
    );
    await userEvent.click(
      await within(form).findByRole("radio", { name: /Loja/ }),
    );
    expect(
      within(form).getByRole("radio", { name: "Só quem já conversou" }),
    ).toBeChecked();
    await userEvent.click(
      within(form).getByRole("radio", { name: "Qualquer pessoa" }),
    );
    await userEvent.click(submit);

    expect(account.createApiToken).toHaveBeenCalledWith({
      name: "Integração",
      scopes: ["read", "send"],
      deviceIds: ["o1"],
      recipientRule: "anyone",
      allowMediaUrls: false,
    });
    const created = await screen.findByRole("dialog", {
      name: "Token criado",
    });
    expect(within(created).getByText(SECRET)).toBeInTheDocument();
    await userEvent.click(
      within(created).getByRole("button", { name: "Concluir" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Gone from the modal for good; only Conectar uses it while the screen is
    // open.
    const connect = screen.getByRole("complementary");
    expect(
      within(connect).getByText("Os valores já vêm com o seu token."),
    ).toBeInTheDocument();
    // Hidden until asked for; the copy still takes the real value.
    expect(within(connect).getByText(MASKED)).toBeInTheDocument();
    expect(
      within(connect).queryByText(`Bearer ${SECRET}`),
    ).not.toBeInTheDocument();
    const reveal = within(connect).getByRole("button", {
      name: "Mostrar token",
    });
    expect(reveal).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(reveal);
    expect(within(connect).getByText(`Bearer ${SECRET}`)).toBeInTheDocument();
    await userEvent.click(
      within(connect).getByRole("button", { name: "Ocultar token" }),
    );
    expect(within(connect).getByText(MASKED)).toBeInTheDocument();
  });

  it("makes no token until the devices are known", async () => {
    devices.list.mockRejectedValue(new Error("down"));
    renderWithProviders(<ApiPage />);
    await screen.findByRole("table", { name: "Tokens de acesso" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Novo token" })).toBeDisabled(),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("revokes a token after asking, and stops showing its value", async () => {
    account.createApiToken.mockResolvedValue({
      token: SECRET,
      apiToken: token(),
    });
    account.revokeApiToken.mockResolvedValue(undefined);
    renderWithProviders(<ApiPage />);
    await screen.findByRole("table", { name: "Tokens de acesso" });

    // Its value, as if it had just been created here.
    await userEvent.click(screen.getByRole("button", { name: "Novo token" }));
    const form = await screen.findByRole("dialog", { name: "Novo token" });
    await userEvent.type(within(form).getByLabelText("Nome"), "Agente");
    await userEvent.click(
      within(form).getByRole("button", { name: "Criar token" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Concluir" }),
    );
    expect(await screen.findByText(MASKED)).toBeInTheDocument();

    await userEvent.click(
      within(rowOf("Agente")).getByRole("button", { name: "Revogar Agente" }),
    );
    const confirm = await screen.findByRole("alertdialog", {
      name: "Revogar token",
    });
    expect(confirm).toHaveTextContent(
      "O que usa Agente para de funcionar na hora. Não dá para desfazer.",
    );
    expect(account.revokeApiToken).not.toHaveBeenCalled();
    await userEvent.click(
      within(confirm).getByRole("button", { name: "Revogar" }),
    );
    expect(account.revokeApiToken).toHaveBeenCalledWith("t1");
    await waitFor(() =>
      expect(screen.queryByText(MASKED)).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Bearer pgo_SEU_TOKEN")).toBeInTheDocument();
  });

  it("explains MCP and REST with this deployment's values, naming no other tool", async () => {
    renderWithProviders(<ApiPage />);
    const connect = await screen.findByRole("complementary");
    expect(
      within(connect).getByText(
        "No seu cliente MCP, adicione um servidor do tipo Streamable HTTP.",
      ),
    ).toBeInTheDocument();
    expect(within(connect).getByText(MCP_URL)).toBeInTheDocument();
    expect(within(connect).getByText("Authorization")).toBeInTheDocument();
    expect(
      within(connect).getByText("Bearer pgo_SEU_TOKEN"),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(DENY);

    await userEvent.click(within(connect).getByRole("radio", { name: "REST" }));
    expect(within(connect).getByText(/^curl /)).toHaveTextContent(
      `curl ${REST_URL}/devices -H "Authorization: Bearer pgo_SEU_TOKEN"`,
    );
    expect(
      within(connect).getByRole("button", { name: "Copiar comando" }),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(DENY);

    // Nor does the form that makes the token.
    await userEvent.click(screen.getByRole("button", { name: "Novo token" }));
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("checkbox", {
        name: /Enviar/,
      }),
    );
    expect(document.body.textContent).not.toMatch(DENY);
  });

  it("names no other tool in any language", () => {
    const files = Object.entries(LOCALES);
    expect(files.length).toBeGreaterThanOrEqual(27);
    for (const [file, texts] of files) {
      const text = JSON.stringify(texts);
      for (const deny of LOCALE_DENY) {
        expect([file, deny.exec(text)?.[0]]).toEqual([file, undefined]);
      }
    }
  });

  it("downloads the collection of this deployment's REST API", async () => {
    renderWithProviders(<ApiPage />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Baixar collection" }),
    );
    expect(download.downloadJson).toHaveBeenCalledTimes(1);
    const [name, collection] = download.downloadJson.mock.calls[0]!;
    expect(name).toBe("pingo-api.postman_collection.json");
    expect(JSON.stringify(collection)).toContain(REST_URL);
  });
});

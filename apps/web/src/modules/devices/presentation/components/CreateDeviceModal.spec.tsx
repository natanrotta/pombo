import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { queryKeys } from "@/core/query/queryKeys";
import { renderWithProviders } from "@/test/render";

const devices = vi.hoisted(() => ({
  create: vi.fn(),
  registerOfficial: vi.fn(),
  getOfficialSetup: vi.fn(),
  registerInstagram: vi.fn(),
  getInstagramSetup: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
const showError = vi.hoisted(() => vi.fn());
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({ showSuccess: vi.fn(), showError }),
}));

const { CreateDeviceModal } = await import("./CreateDeviceModal");

const SETUP = {
  enabled: true,
  callbackUrl: "https://api.pingo.test/webhook",
  verifyToken: "verify-me",
  fields: ["messages", "account_update"],
};
const TOKEN = "fake-meta-token-for-the-specs";
const CREATED = { id: "new-1", webhookSecret: "whs_new" };

const onClose = vi.fn();
function render() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithProviders(<CreateDeviceModal isOpen onClose={onClose} />, {
    queryClient,
  });
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const tokenField = () => screen.getByLabelText("Token de acesso");
const chooseOfficial = async () => {
  const option = await button(/^WhatsApp Oficial/);
  await waitFor(() => expect(option).toBeEnabled());
  await userEvent.click(option);
};
const fillOfficial = async () => {
  await userEvent.type(
    await screen.findByLabelText("Nome do dispositivo"),
    "Loja",
  );
  await userEvent.type(tokenField(), ` ${TOKEN} `);
  await userEvent.type(screen.getByLabelText(/\(WABA\)/), "100100");
  await userEvent.type(
    screen.getByLabelText("ID do número de telefone"),
    "200200",
  );
};
const submit = async () => userEvent.click(await button("Criar"));

beforeEach(() => {
  vi.resetAllMocks();
  devices.getOfficialSetup.mockResolvedValue(SETUP);
  devices.getInstagramSetup.mockResolvedValue({
    ...SETUP,
    callbackUrl: "https://api.pingo.test/instagram/webhook",
    fields: ["messages", "comments", "mentions"],
  });
});

describe("CreateDeviceModal", () => {
  it("creates an unofficial device as before, after its type", async () => {
    devices.create.mockResolvedValue(CREATED);
    render();
    await userEvent.click(await button(/^WhatsApp Conecte/));
    await userEvent.type(
      await screen.findByLabelText("Nome do dispositivo"),
      " Vendas ",
    );
    await submit();
    expect(await screen.findByDisplayValue("whs_new")).toBeInTheDocument();
    expect(devices.create).toHaveBeenCalledWith({ name: "Vendas" });
    expect(screen.queryByText(/Falta configurar/)).not.toBeInTheDocument();
  });

  it("registers an official one, and says what is left to do at Meta", async () => {
    devices.registerOfficial.mockResolvedValue(CREATED);
    const { queryClient } = render();
    await chooseOfficial();
    await fillOfficial();
    expect(tokenField()).toHaveAttribute("type", "password");
    await submit();

    expect(await screen.findByDisplayValue("whs_new")).toBeInTheDocument();
    expect(devices.registerOfficial).toHaveBeenCalledWith({
      name: "Loja",
      token: TOKEN,
      businessId: "100100",
      phoneId: "200200",
    });
    for (const text of [SETUP.callbackUrl, SETUP.verifyToken, "messages"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByText(/modo Ao vivo/)).toBeInTheDocument();
    // Neither the page nor the cache has the token any more.
    expect(document.body.innerHTML).not.toContain(TOKEN);
    await waitFor(() =>
      expect(
        JSON.stringify(
          queryClient
            .getMutationCache()
            .getAll()
            .map(({ state }) => state),
        ),
      ).not.toContain(TOKEN),
    );
  });

  it("checks the fields before it asks anything", async () => {
    render();
    await chooseOfficial();
    await userEvent.type(
      await screen.findByLabelText("ID do número de telefone"),
      "+55 11",
    );
    await submit();
    expect(screen.getByText("Informe um nome.")).toBeInTheDocument();
    expect(screen.getAllByText("Preencha este campo.")).toHaveLength(2);
    expect(screen.getByText(/Use só números/)).toBeInTheDocument();
    expect(devices.registerOfficial).not.toHaveBeenCalled();
  });

  it("shows what Meta refused next to its field", async () => {
    devices.registerOfficial.mockRejectedValue(
      new AppError(
        "Número fora da conta: confira",
        ErrorCodes.OFFICIAL_PHONE_NOT_FOUND,
        422,
      ),
    );
    render();
    await chooseOfficial();
    await fillOfficial();
    await submit();
    expect(
      await screen.findByText("Número fora da conta: confira"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("ID do número de telefone")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(tokenField()).toHaveValue(` ${TOKEN} `);
  });

  describe("when it is not confirmed", () => {
    const mayExist = () =>
      screen.queryByText("Não sabemos se o dispositivo foi criado");
    const noAnswer = new AppError("Sem conexão", "NETWORK_ERROR", 0);

    it.each([
      ["no network or a timeout", noAnswer, true],
      [
        "a page of the proxy",
        new AppError("Erro inesperado", "UNKNOWN_ERROR", 502),
        true,
      ],
      [
        "a failure of the API itself",
        new AppError("Erro interno", ErrorCodes.INTERNAL_ERROR, 500),
        true,
      ],
      [
        "a failure of Meta, before or after it was created",
        new AppError("Tente de novo", ErrorCodes.META_UNAVAILABLE, 503),
        true,
      ],
      [
        "no official API in this server",
        new AppError("Não configurada", ErrorCodes.OFFICIAL_DISABLED, 503),
        false,
      ],
      [
        "a refusal",
        new AppError("Token inválido", ErrorCodes.OFFICIAL_TOKEN_INVALID, 422),
        false,
      ],
    ])("%s", async (_name, error, isUnknown) => {
      devices.registerOfficial.mockRejectedValue(error);
      const { queryClient } = render();
      const invalidate = vi.spyOn(queryClient, "invalidateQueries");
      await chooseOfficial();
      await fillOfficial();
      await submit();

      if (isUnknown) {
        await waitFor(() => expect(mayExist()).toBeInTheDocument());
        expect(screen.getByText(/exclua e cadastre de novo/)).toBeVisible();
        expect(showError).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(showError).toHaveBeenCalledTimes(1));
        expect(mayExist()).not.toBeInTheDocument();
      }
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: queryKeys.devices.list(),
      });
    });

    it("goes on saying so when the number is in use in the next try", async () => {
      devices.registerOfficial
        .mockRejectedValueOnce(noAnswer)
        .mockRejectedValueOnce(
          new AppError(
            "Este número já está em uso",
            ErrorCodes.OFFICIAL_ALREADY_REGISTERED,
            409,
          ),
        );
      render();
      await chooseOfficial();
      await fillOfficial();
      await submit();
      await waitFor(() => expect(mayExist()).toBeInTheDocument());
      await submit();
      expect(
        await screen.findByText("Este número já está em uso"),
      ).toBeInTheDocument();
      expect(mayExist()).toBeInTheDocument();

      await userEvent.click(await button("Voltar"));
      await chooseOfficial();
      expect(mayExist()).toBeInTheDocument();
      await userEvent.click(await button("Fechar"));
      await chooseOfficial();
      expect(mayExist()).not.toBeInTheDocument();
    });
  });

  it("forgets the token when the person goes back", async () => {
    render();
    await chooseOfficial();
    await fillOfficial();
    await userEvent.click(await button("Voltar"));
    await chooseOfficial();
    await waitFor(() => expect(tokenField()).toHaveValue(""));
  });

  it("says when this server has no official API", async () => {
    devices.getOfficialSetup.mockResolvedValue({ ...SETUP, enabled: false });
    render();
    await screen.findByText(/Não está configurado neste servidor/);
    expect(await button(/^WhatsApp Oficial/)).toBeDisabled();
    expect(await button(/^WhatsApp Conecte/)).toBeEnabled();
  });

  it("a failed check does not block the official option", async () => {
    devices.getOfficialSetup.mockRejectedValue(new Error("offline"));
    render();
    await chooseOfficial();
    expect(await screen.findByLabelText("Token de acesso")).toBeInTheDocument();
  });

  it("cannot be closed until the answer, which has the only copy of the secret", async () => {
    let answer = (_: unknown) => {};
    devices.create.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render();
    await userEvent.click(await button(/^WhatsApp Conecte/));
    await userEvent.type(
      await screen.findByLabelText("Nome do dispositivo"),
      "Vendas",
    );
    await submit();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Voltar" })).toBeDisabled(),
    );
    expect(screen.getByRole("button", { name: "Fechar" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    answer(CREATED);
    expect(await screen.findByDisplayValue("whs_new")).toBeInTheDocument();
  });

  it("can be closed again after an error", async () => {
    devices.create.mockRejectedValue(new Error("offline"));
    render();
    await userEvent.click(await button(/^WhatsApp Conecte/));
    await userEvent.type(
      await screen.findByLabelText("Nome do dispositivo"),
      "Vendas",
    );
    await submit();
    const close = await button("Fechar");
    await waitFor(() => expect(close).toBeEnabled());
    await userEvent.click(close);
    expect(onClose).toHaveBeenCalled();
  });

  describe("an Instagram account", () => {
    const chooseInstagram = async () => {
      const option = await button(/^Instagram/);
      await waitFor(() => expect(option).toBeEnabled());
      await userEvent.click(option);
    };
    const fillInstagram = async () => {
      await userEvent.type(
        await screen.findByLabelText("Nome do dispositivo"),
        "Loja",
      );
      await userEvent.type(
        screen.getByLabelText("ID da conta do Instagram"),
        " 17841400001 ",
      );
      await userEvent.type(tokenField(), TOKEN);
    };

    it("registers it, and says what is left to do at Meta", async () => {
      devices.registerInstagram.mockResolvedValue(CREATED);
      render();
      await chooseInstagram();
      await fillInstagram();
      expect(tokenField()).toHaveAttribute("type", "password");
      await submit();

      expect(await screen.findByDisplayValue("whs_new")).toBeInTheDocument();
      expect(devices.registerInstagram).toHaveBeenCalledWith({
        name: "Loja",
        instagramId: "17841400001",
        token: TOKEN,
      });
      expect(
        screen.getByText("https://api.pingo.test/instagram/webhook"),
      ).toBeInTheDocument();
      expect(screen.getByText("mentions")).toBeInTheDocument();
      expect(document.body.innerHTML).not.toContain(TOKEN);
    });

    // ── Negative path ──
    it("shows an account in use next to its field", async () => {
      devices.registerInstagram.mockRejectedValue(
        new AppError(
          "Esta conta já está em uso",
          ErrorCodes.INSTAGRAM_ALREADY_REGISTERED,
          409,
        ),
      );
      render();
      await chooseInstagram();
      await fillInstagram();
      await submit();
      expect(
        await screen.findByText("Esta conta já está em uso"),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("ID da conta do Instagram")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
    });

    it("checks the id before it asks anything", async () => {
      render();
      await chooseInstagram();
      await userEvent.type(
        await screen.findByLabelText("ID da conta do Instagram"),
        "@loja",
      );
      await submit();
      expect(screen.getByText(/Use só números/)).toBeInTheDocument();
      expect(devices.registerInstagram).not.toHaveBeenCalled();
    });

    it("cannot be chosen when this server has no Instagram", async () => {
      devices.getInstagramSetup.mockResolvedValue({ ...SETUP, enabled: false });
      render();
      await screen.findByText(/O Instagram está desligado neste servidor/);
      expect(await button(/^Instagram/)).toBeDisabled();
      expect(await button(/^WhatsApp Oficial/)).toBeEnabled();
    });
  });
});

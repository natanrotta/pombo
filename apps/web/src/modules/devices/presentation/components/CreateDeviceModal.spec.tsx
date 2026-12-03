import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { queryKeys } from "@/core/query/queryKeys";
import { useLocation } from "react-router-dom";
import { renderWithProviders } from "@/test/render";

const devices = vi.hoisted(() => ({
  create: vi.fn(),
  connect: vi.fn(),
  getQr: vi.fn(),
  registerOfficial: vi.fn(),
  getOfficialSetup: vi.fn(),
  registerInstagram: vi.fn(),
  getInstagramSetup: vi.fn(),
  listSignupNumbers: vi.fn(),
  signupOfficial: vi.fn(),
  listSignupInstagramAccounts: vi.fn(),
  signupInstagram: vi.fn(),
  signupInstagramLogin: vi.fn(),
}));
const facebook = vi.hoisted(() => ({
  loadFacebookSdk: vi.fn(),
  loadedFacebookSdk: vi.fn(),
  loginWithFacebook: vi.fn(),
}));
vi.mock("@/shared/lib/facebook-sdk", () => facebook);
const instagramLogin = vi.hoisted(() => ({ loginWithInstagram: vi.fn() }));
vi.mock("@/shared/lib/instagram-login", () => instagramLogin);
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
const showError = vi.hoisted(() => vi.fn());
const showSuccess = vi.hoisted(() => vi.fn());
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({ showSuccess, showError }),
}));
// jsdom has no canvas to draw the code on.
vi.mock("qrcode", () => ({
  default: { toDataURL: () => Promise.resolve("data:image/png;base64,QR") },
}));

const { CreateDeviceModal } = await import("./CreateDeviceModal");

const SETUP = {
  enabled: true,
  callbackUrl: "https://api.pingo.test/webhook",
  verifyToken: "verify-me",
  fields: ["messages", "account_update"],
  login: null,
  instagramLogin: null,
};
const LOGIN = { appId: "123", configId: "456", graphVersion: "v27.0" };
const TOKEN = "fake-meta-token-for-the-specs";
const CREATED = { id: "new-1", webhookSecret: "whs_new" };

const onClose = vi.fn();
function Location() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}
function render() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithProviders(
    <>
      <CreateDeviceModal isOpen onClose={onClose} />
      <Location />
    </>,
    { queryClient },
  );
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const tokenField = () => screen.getByLabelText("Token de acesso");
/** The one-time secret: there, behind dots until the eye shows it. */
const expectSecret = async () => {
  const field = await screen.findByLabelText("Segredo do webhook");
  expect(field).toHaveValue("whs_new");
  expect(field).toHaveAttribute("type", "password");
  expect(field).toHaveAttribute("readonly");
};
const chooseOfficial = async () => {
  const option = await button(/^WhatsApp · API oficial/);
  await waitFor(() => expect(option).toBeEnabled());
  await userEvent.click(option);
};
const fillOfficial = async () => {
  await userEvent.type(
    await screen.findByLabelText("Nome do dispositivo"),
    "Loja",
  );
  await userEvent.type(tokenField(), ` ${TOKEN} `);
  await userEvent.type(
    screen.getByLabelText("ID da conta do WhatsApp Business"),
    "100100",
  );
  await userEvent.type(
    screen.getByLabelText("ID do número de telefone"),
    "200200",
  );
};
/** "Conectar" for Meta's channels, "Gerar QR Code" for a QR number. */
const submit = async () =>
  userEvent.click(await button(/^(Conectar|Gerar QR Code)$/));

beforeEach(() => {
  vi.resetAllMocks();
  facebook.loadFacebookSdk.mockResolvedValue({});
  facebook.loadedFacebookSdk.mockReturnValue({});
  devices.getOfficialSetup.mockResolvedValue(SETUP);
  devices.connect.mockResolvedValue({ id: CREATED.id, status: "CONNECTING" });
  devices.getQr.mockResolvedValue({ status: "QR_PENDING", qr: "2@code" });
  devices.getInstagramSetup.mockResolvedValue({
    ...SETUP,
    callbackUrl: "https://api.pingo.test/instagram/webhook",
    fields: ["messages", "comments", "mentions"],
  });
});

describe("CreateDeviceModal", () => {
  describe("the login with Facebook", () => {
    it("is not offered without a configuration on the server", async () => {
      render();
      await chooseOfficial();
      await screen.findByLabelText("Token de acesso");
      expect(
        screen.queryByRole("button", { name: "Logar com Facebook" }),
      ).not.toBeInTheDocument();
    });

    it("connects the number the embedded signup picked, beside the form", async () => {
      devices.getOfficialSetup.mockResolvedValue({ ...SETUP, login: LOGIN });
      facebook.loginWithFacebook.mockResolvedValue({
        grant: { code: "the-code" },
        whatsapp: { businessId: "100100", phoneId: "200200" },
      });
      devices.signupOfficial.mockResolvedValue(CREATED);
      render();
      await chooseOfficial();
      const login = await button("Logar com Facebook");
      // The manual form is still there.
      expect(tokenField()).toBeInTheDocument();
      await waitFor(() => expect(login).toBeEnabled());
      await userEvent.click(login);

      await expectSecret();
      expect(facebook.loginWithFacebook).toHaveBeenCalledWith(
        {},
        { configId: "456", whatsapp: true },
      );
      expect(devices.signupOfficial).toHaveBeenCalledWith({
        name: "WhatsApp",
        code: "the-code",
        businessId: "100100",
        phoneId: "200200",
      });
    });

    it("lists the numbers of a user's token, and connects the one picked", async () => {
      devices.getOfficialSetup.mockResolvedValue({ ...SETUP, login: LOGIN });
      facebook.loginWithFacebook.mockResolvedValue({
        grant: { accessToken: "user-token" },
        whatsapp: null,
      });
      devices.listSignupNumbers.mockResolvedValue([
        {
          businessId: "1",
          phoneId: "11",
          displayPhoneNumber: "+55 11 1111",
          verifiedName: "Loja A",
        },
        {
          businessId: "2",
          phoneId: "22",
          displayPhoneNumber: "+55 11 2222",
          verifiedName: null,
        },
      ]);
      devices.signupOfficial.mockResolvedValue(CREATED);
      render();
      await chooseOfficial();
      const login = await button("Logar com Facebook");
      await waitFor(() => expect(login).toBeEnabled());
      await userEvent.click(login);
      await userEvent.click(await button(/\+55 11 2222/));

      await expectSecret();
      expect(devices.listSignupNumbers).toHaveBeenCalledWith("user-token");
      expect(devices.signupOfficial).toHaveBeenCalledWith({
        name: "+55 11 2222",
        accessToken: "user-token",
        businessId: "2",
        phoneId: "22",
      });
    });

    it("connects the only Instagram account of the login, with the typed name", async () => {
      devices.getInstagramSetup.mockResolvedValue({ ...SETUP, login: LOGIN });
      facebook.loginWithFacebook.mockResolvedValue({
        grant: { accessToken: "user-token" },
        whatsapp: null,
      });
      devices.listSignupInstagramAccounts.mockResolvedValue([
        {
          instagramId: "17841400000000001",
          username: "loja",
          pageName: "Loja",
        },
      ]);
      devices.signupInstagram.mockResolvedValue(CREATED);
      render();
      const option = await button(/^Instagram/);
      await waitFor(() => expect(option).toBeEnabled());
      await userEvent.click(option);
      await userEvent.type(
        await screen.findByLabelText("Nome do dispositivo"),
        "Direct",
      );
      const login = await button("Logar com Facebook");
      await waitFor(() => expect(login).toBeEnabled());
      await userEvent.click(login);

      await expectSecret();
      expect(facebook.loginWithFacebook).toHaveBeenCalledWith(
        {},
        { configId: "456", whatsapp: false },
      );
      expect(devices.signupInstagram).toHaveBeenCalledWith({
        name: "Direct",
        instagramId: "17841400000000001",
        accessToken: "user-token",
      });
    });

    it("connects an account with no Page through Instagram's own login", async () => {
      devices.getInstagramSetup.mockResolvedValue({
        ...SETUP,
        instagramLogin: { appId: "999", scopes: ["instagram_business_basic"] },
      });
      instagramLogin.loginWithInstagram.mockResolvedValue({
        code: "the-code",
        redirectUri: "http://localhost:3000/oauth/instagram",
      });
      devices.signupInstagramLogin.mockResolvedValue(CREATED);
      render();
      const option = await button(/^Instagram/);
      await waitFor(() => expect(option).toBeEnabled());
      await userEvent.click(option);
      // Without the login with Facebook, only Instagram's.
      expect(
        screen.queryByRole("button", { name: "Logar com Facebook" }),
      ).not.toBeInTheDocument();
      await userEvent.click(await button("Logar com Instagram"));

      await expectSecret();
      expect(instagramLogin.loginWithInstagram).toHaveBeenCalledWith(
        { appId: "999", scopes: ["instagram_business_basic"] },
        expect.any(AbortSignal),
      );
      expect(devices.signupInstagramLogin).toHaveBeenCalledWith({
        name: "",
        code: "the-code",
        redirectUri: "http://localhost:3000/oauth/instagram",
      });
    });

    it("says so when Instagram's window gives no code", async () => {
      devices.getInstagramSetup.mockResolvedValue({
        ...SETUP,
        instagramLogin: { appId: "999", scopes: [] },
      });
      instagramLogin.loginWithInstagram.mockResolvedValue(null);
      render();
      const option = await button(/^Instagram/);
      await waitFor(() => expect(option).toBeEnabled());
      await userEvent.click(option);
      await userEvent.click(await button("Logar com Instagram"));

      expect(
        await screen.findByText(/O Instagram não concluiu o login/),
      ).toBeInTheDocument();
      expect(devices.signupInstagramLogin).not.toHaveBeenCalled();
    });

    it("says so when the login reaches nothing", async () => {
      devices.getInstagramSetup.mockResolvedValue({ ...SETUP, login: LOGIN });
      facebook.loginWithFacebook.mockResolvedValue({
        grant: { accessToken: "user-token" },
        whatsapp: null,
      });
      devices.listSignupInstagramAccounts.mockResolvedValue([]);
      render();
      const option = await button(/^Instagram/);
      await waitFor(() => expect(option).toBeEnabled());
      await userEvent.click(option);
      const login = await button("Logar com Facebook");
      await waitFor(() => expect(login).toBeEnabled());
      await userEvent.click(login);

      expect(
        await screen.findByText(/O login não deu acesso a nada/),
      ).toBeInTheDocument();
      expect(devices.signupInstagram).not.toHaveBeenCalled();
    });
  });

  describe("a QR number", () => {
    const chooseWhatsApp = async () =>
      userEvent.click(await button(/^WhatsApp Conecte/));

    it("is created, shows its code and turns connected by itself", async () => {
      devices.create.mockResolvedValue(CREATED);
      render();
      await chooseWhatsApp();
      await userEvent.type(
        await screen.findByLabelText("Nome do dispositivo"),
        " Vendas ",
      );
      await submit();

      // The history import is off unless asked.
      expect(devices.create).toHaveBeenCalledWith({
        name: "Vendas",
        syncHistory: false,
      });
      expect(
        await screen.findByRole("img", { name: /QR Code para parear/ }),
      ).toBeInTheDocument();
      expect(screen.getByText("Leia o QR Code")).toBeInTheDocument();
      expect(screen.getByText("Aparelhos conectados")).toBeInTheDocument();
      expect(screen.getByText("Esperando a leitura")).toBeInTheDocument();
      // The secret shows from the moment it exists.
      await expectSecret();
      expect(
        screen.getByRole("button", { name: "Copiar segredo" }),
      ).toBeVisible();
      // Meta's checklist is not about a QR number.
      expect(screen.queryByText(/Falta configurar/)).not.toBeInTheDocument();
      expect(devices.connect).toHaveBeenCalledWith(CREATED.id);

      // The phone read it: "Já escaneei" asks now instead of at the next poll.
      devices.getQr.mockResolvedValue({ status: "CONNECTED", qr: null });
      await userEvent.click(await button("Já escaneei"));
      expect(
        await screen.findByText(/começa a receber mensagens/),
      ).toBeInTheDocument();
      expect(showSuccess).toHaveBeenCalledWith("Dispositivo conectado.");

      await userEvent.click(await button("Abrir dispositivo"));
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/devices/new-1",
      );
    });

    it("cannot be lost to Esc while the secret is on screen", async () => {
      devices.create.mockResolvedValue(CREATED);
      render();
      await chooseWhatsApp();
      await userEvent.type(
        await screen.findByLabelText("Nome do dispositivo"),
        "Vendas",
      );
      await submit();
      await expectSecret();
      await userEvent.keyboard("{Escape}");
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Segredo do webhook")).toBeInTheDocument();
    });

    describe("the poll of the status", () => {
      beforeEach(() => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
      });
      afterEach(() => {
        vi.useRealTimers();
      });

      const createAndPair = async (
        user: ReturnType<typeof userEvent.setup>,
      ) => {
        devices.create.mockResolvedValue(CREATED);
        await user.click(await button(/^WhatsApp Conecte/));
        await user.type(
          await screen.findByLabelText("Nome do dispositivo"),
          "Vendas",
        );
        await user.click(await button("Gerar QR Code"));
        await screen.findByRole("img", { name: /QR Code para parear/ });
      };

      it("stops once connected, and connected stays", async () => {
        const user = userEvent.setup({
          advanceTimers: vi.advanceTimersByTime,
        });
        render();
        await createAndPair(user);

        devices.getQr.mockResolvedValue({ status: "CONNECTED", qr: null });
        await act(() => vi.advanceTimersByTimeAsync(3_000));
        expect(await button("Abrir dispositivo")).toBeInTheDocument();
        const calls = devices.getQr.mock.calls.length;

        // Whatever the session does next is not this pairing's business.
        devices.getQr.mockResolvedValue({ status: "QR_PENDING", qr: "3@x" });
        await act(() => vi.advanceTimersByTimeAsync(15_000));
        expect(devices.getQr).toHaveBeenCalledTimes(calls);
        expect(
          screen.getByRole("button", { name: "Abrir dispositivo" }),
        ).toBeInTheDocument();
        expect(
          screen.queryByRole("img", { name: /QR Code para parear/ }),
        ).not.toBeInTheDocument();
      });

      it("stops when the modal closes", async () => {
        const user = userEvent.setup({
          advanceTimers: vi.advanceTimersByTime,
        });
        const { rerender } = render();
        await createAndPair(user);

        rerender(<CreateDeviceModal isOpen={false} onClose={onClose} />);
        const calls = devices.getQr.mock.calls.length;
        await act(() => vi.advanceTimersByTimeAsync(15_000));
        expect(devices.getQr).toHaveBeenCalledTimes(calls);
      });
    });

    it("imports the last 90 days of history only when asked", async () => {
      devices.create.mockResolvedValue(CREATED);
      render();
      await chooseWhatsApp();
      await userEvent.type(
        await screen.findByLabelText("Nome do dispositivo"),
        "Vendas",
      );
      const sync = screen.getByRole("checkbox", {
        name: /Sincronizar histórico \(últimos 90 dias\)/,
      });
      expect(sync).not.toBeChecked();
      await userEvent.click(sync);
      expect(sync).toBeChecked();
      await submit();

      expect(devices.create).toHaveBeenCalledWith({
        name: "Vendas",
        syncHistory: true,
      });
    });

    it("forgets the history choice when the person goes back", async () => {
      render();
      await chooseWhatsApp();
      await userEvent.click(
        await screen.findByRole("checkbox", { name: /Sincronizar histórico/ }),
      );
      await userEvent.click(await button("Voltar"));
      await chooseWhatsApp();
      expect(
        await screen.findByRole("checkbox", { name: /Sincronizar histórico/ }),
      ).not.toBeChecked();
    });

    it("asks for a name before it creates anything", async () => {
      render();
      await chooseWhatsApp();
      await screen.findByLabelText("Nome do dispositivo");
      await submit();
      expect(screen.getByText("Informe um nome.")).toBeInTheDocument();
      expect(devices.create).not.toHaveBeenCalled();
    });

    it("offers a retry when the session cannot start", async () => {
      devices.create.mockResolvedValue(CREATED);
      devices.connect.mockRejectedValueOnce(new Error("offline"));
      render();
      await chooseWhatsApp();
      await userEvent.type(
        await screen.findByLabelText("Nome do dispositivo"),
        "Vendas",
      );
      await submit();
      await userEvent.click(await button("Tentar de novo"));
      expect(
        await screen.findByRole("img", { name: /QR Code para parear/ }),
      ).toBeInTheDocument();
      expect(devices.connect).toHaveBeenCalledTimes(2);
    });

    it("can be left to connect later", async () => {
      devices.create.mockResolvedValue(CREATED);
      render();
      await chooseWhatsApp();
      await userEvent.type(
        await screen.findByLabelText("Nome do dispositivo"),
        "Vendas",
      );
      await submit();
      await userEvent.click(await button("Conectar depois"));
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("registers an official one, and says what is left to do at Meta", async () => {
    devices.registerOfficial.mockResolvedValue(CREATED);
    const { queryClient } = render();
    await chooseOfficial();
    await fillOfficial();
    expect(tokenField()).toHaveAttribute("type", "password");
    await submit();

    await expectSecret();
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
    expect(await button(/^WhatsApp · API oficial/)).toBeDisabled();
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
    await expectSecret();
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
    await waitFor(() => expect(showError).toHaveBeenCalledTimes(1));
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

      await expectSecret();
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
      expect(await button(/^WhatsApp · API oficial/)).toBeEnabled();
    });
  });
});

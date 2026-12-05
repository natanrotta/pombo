import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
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
  getOfficialSetup: vi.fn(),
  getInstagramSetup: vi.fn(),
  listSignupNumbers: vi.fn(),
  signupOfficial: vi.fn(),
  listSignupInstagramAccounts: vi.fn(),
  signupInstagram: vi.fn(),
}));
const facebook = vi.hoisted(() => ({
  loadFacebookSdk: vi.fn(),
  loadedFacebookSdk: vi.fn(),
  loginWithFacebook: vi.fn(),
}));
vi.mock("@/shared/lib/facebook-sdk", () => facebook);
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
};
const LOGIN = {
  appId: "123",
  configId: "456",
  graphVersion: "v27.0",
  grant: "code" as const,
};
const CREATED = { id: "new-1", webhookSecret: "whs_new" };

const onClose = vi.fn();
const mayExistNotice = () =>
  screen.queryByText("Não sabemos se o dispositivo foi criado");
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
const chooseInstagram = async () => {
  const option = await button(/^Instagram/);
  await waitFor(() => expect(option).toBeEnabled());
  await userEvent.click(option);
};
/** One step of the login shows at a time: each has its own `data-cy`. */
const step = (name: "guide" | "waiting" | "choose" | "problem") =>
  document.querySelector<HTMLElement>(`[data-cy="meta-signup-${name}"]`);
const NUMBERS = [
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
];
const ACCOUNTS = [
  { instagramId: "17841400000000001", username: "loja", pageName: "Loja" },
  { instagramId: "17841400000000002", username: "atelie", pageName: "Ateliê" },
];
const LISTED = { proof: { code: "the-code" }, whatsapp: null };
/** The login that the API keeps once it listed what the code reaches. */
const SIGNUP_ID = "4b0e5c1e-8f9a-4d3b-9c2e-1a2b3c4d5e6f";
/** A promise the test settles by hand, to see the screen while it waits. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}
/** Clicks Meta's blue button once the SDK is ready. */
const logInWithFacebook = async () => {
  const login = await button("Logar com Facebook");
  await waitFor(() => expect(login).toBeEnabled());
  await userEvent.click(login);
};
const PICKED = {
  proof: { code: "the-code" },
  whatsapp: { businessId: "100100", phoneId: "200200" },
};
/** "Gerar QR Code": only a QR number has a form. */
const submit = async () => userEvent.click(await button("Gerar QR Code"));

beforeEach(() => {
  vi.resetAllMocks();
  facebook.loadFacebookSdk.mockResolvedValue({});
  facebook.loadedFacebookSdk.mockReturnValue({});
  devices.getOfficialSetup.mockResolvedValue({ ...SETUP, login: LOGIN });
  devices.connect.mockResolvedValue({ id: CREATED.id, status: "CONNECTING" });
  devices.getQr.mockResolvedValue({ status: "QR_PENDING", qr: "2@code" });
  devices.getInstagramSetup.mockResolvedValue({
    ...SETUP,
    login: LOGIN,
    callbackUrl: "https://api.pingo.test/instagram/webhook",
    fields: ["messages", "comments", "mentions"],
  });
});

describe("CreateDeviceModal", () => {
  describe("the login with Facebook", () => {
    it("cannot be chosen without a login configured on the server", async () => {
      devices.getOfficialSetup.mockResolvedValue(SETUP);
      render();
      await screen.findByText(/META_WHATSAPP_SIGNUP_CONFIG_ID/);
      expect(await button(/^WhatsApp · API oficial/)).toBeDisabled();
    });

    it("starts with a short guide and Meta's button, with no form to fill", async () => {
      render();
      await chooseOfficial();
      const guide = await waitFor(() => {
        expect(step("guide")).not.toBeNull();
        return step("guide")!;
      });
      // One sentence and at most three checks: the flow shows the rest.
      expect(guide).toHaveTextContent(/^Conecte o número pelo login da Meta/);
      expect(guide.querySelectorAll("li")).toHaveLength(3);
      expect(guide.querySelector("ol")).toBeNull();
      expect(screen.queryByText("Como conectar")).not.toBeInTheDocument();
      expect(await button("Logar com Facebook")).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      expect(step("waiting")).toBeNull();
      expect(step("choose")).toBeNull();
      expect(step("problem")).toBeNull();
      // The new step takes the focus.
      await waitFor(() => expect(guide.querySelector("p")).toHaveFocus());
    });

    it("an Instagram account has its own three checks", async () => {
      render();
      await chooseInstagram();
      const guide = await waitFor(() => {
        expect(step("guide")).not.toBeNull();
        return step("guide")!;
      });
      expect(guide).toHaveTextContent(/^Conecte a conta pelo login da Meta/);
      expect(guide.querySelectorAll("li")).toHaveLength(3);
      expect(guide).toHaveTextContent(/Página do Facebook que você administra/);
    });

    it("shows only the wait while Meta's window is open, then while it connects", async () => {
      const login = deferred<typeof PICKED | null>();
      const signup = deferred<typeof CREATED>();
      facebook.loginWithFacebook.mockReturnValue(login.promise);
      devices.signupOfficial.mockReturnValue(signup.promise);
      render();
      await chooseOfficial();
      await logInWithFacebook();

      const waiting = await waitFor(() => {
        expect(step("waiting")).not.toBeNull();
        return step("waiting")!;
      });
      expect(waiting).toHaveTextContent("Conclua o login na janela da Meta.");
      // Announced, and in the place of the guide and the button.
      expect(waiting.parentElement).toHaveAttribute("aria-live", "polite");
      expect(waiting).toHaveFocus();
      expect(step("guide")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Logar com Facebook" }),
      ).not.toBeInTheDocument();
      // Meta's window may never answer: the person can still leave.
      expect(screen.getByRole("button", { name: "Voltar" })).toBeEnabled();

      login.resolve(PICKED);
      await waitFor(() =>
        expect(step("waiting")).toHaveTextContent("Conectando…"),
      );
      expect(step("guide")).toBeNull();
      // The answer has the only copy of the secret: nothing closes the modal.
      expect(screen.getByRole("button", { name: "Voltar" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Fechar" })).toBeDisabled();

      signup.resolve(CREATED);
      await expectSecret();
    });

    it("goes back to the button when Meta's window is closed", async () => {
      facebook.loginWithFacebook.mockResolvedValue(null);
      render();
      await chooseOfficial();
      await logInWithFacebook();
      await waitFor(() => expect(step("guide")).not.toBeNull());
      expect(await button("Logar com Facebook")).toBeEnabled();
      expect(step("problem")).toBeNull();
      expect(devices.listSignupNumbers).not.toHaveBeenCalled();
    });

    it("ignores a login that answers after the person left the wait", async () => {
      const login = deferred<typeof LISTED>();
      facebook.loginWithFacebook.mockReturnValue(login.promise);
      render();
      await chooseOfficial();
      await logInWithFacebook();
      await waitFor(() => expect(step("waiting")).not.toBeNull());

      await userEvent.click(await button("Voltar"));
      expect(step("guide")).not.toBeNull();
      await act(async () => login.resolve(LISTED));
      expect(devices.listSignupNumbers).not.toHaveBeenCalled();
      expect(step("guide")).not.toBeNull();
    });

    it("connects the number the embedded signup picked, and says what is next", async () => {
      facebook.loginWithFacebook.mockResolvedValue(PICKED);
      devices.signupOfficial.mockResolvedValue(CREATED);
      render();
      await chooseOfficial();
      await logInWithFacebook();

      await expectSecret();
      expect(step("choose")).toBeNull();
      const next = document.querySelector('[data-cy="meta-next-steps"]')!;
      expect(next).toHaveTextContent("Próximos passos");
      expect(next.querySelectorAll("li")).toHaveLength(2);
      expect(next.querySelector("p + p")).toBeNull();
      expect(facebook.loginWithFacebook).toHaveBeenCalledWith(
        {},
        { configId: "456", grant: "code", whatsapp: true },
      );
      expect(devices.signupOfficial).toHaveBeenCalledWith({
        name: "WhatsApp",
        code: "the-code",
        businessId: "100100",
        phoneId: "200200",
      });
    });

    it("lists several numbers alone on the screen, and connects the one picked", async () => {
      facebook.loginWithFacebook.mockResolvedValue(LISTED);
      devices.listSignupNumbers.mockResolvedValue({
        signupId: SIGNUP_ID,
        numbers: NUMBERS,
      });
      devices.signupOfficial.mockResolvedValue(CREATED);
      render();
      await chooseOfficial();
      await logInWithFacebook();

      const list = await waitFor(() => {
        expect(step("choose")).not.toBeNull();
        return step("choose")!;
      });
      // Only the list: no guide above it to scroll past.
      expect(step("guide")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Logar com Facebook" }),
      ).not.toBeInTheDocument();
      expect(
        within(list).getByRole("heading", { name: "Escolha o número" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("group", { name: "Escolha o número" })).toBe(
        list,
      );
      const options = within(list).getAllByRole("button");
      // The number, with the verified name under it when Meta has one.
      expect(options.map((option) => option.textContent)).toEqual([
        "+55 11 1111Loja A",
        "+55 11 2222",
      ]);
      for (const option of options) {
        expect(option.querySelector("svg")).not.toBeNull();
      }
      expect(options[0]).toHaveFocus();

      await userEvent.click(options[1]!);
      await expectSecret();
      expect(devices.listSignupNumbers).toHaveBeenCalledWith({
        code: "the-code",
      });
      expect(devices.signupOfficial).toHaveBeenCalledWith({
        name: "+55 11 2222",
        signupId: SIGNUP_ID,
        businessId: "2",
        phoneId: "22",
      });
    });

    it("lists several Instagram accounts by @username, with the Page under each", async () => {
      facebook.loginWithFacebook.mockResolvedValue(LISTED);
      devices.listSignupInstagramAccounts.mockResolvedValue({
        signupId: SIGNUP_ID,
        accounts: ACCOUNTS,
      });
      devices.signupInstagram.mockResolvedValue(CREATED);
      render();
      await chooseInstagram();
      await logInWithFacebook();

      const list = within(
        await screen.findByRole("group", { name: "Escolha a conta" }),
      );
      expect(step("guide")).toBeNull();
      expect(
        list.getAllByRole("button").map((option) => option.textContent),
      ).toEqual(["@lojaLoja", "@atelieAteliê"]);

      await userEvent.click(list.getByRole("button", { name: /@atelie/ }));
      await expectSecret();
      expect(devices.signupInstagram).toHaveBeenCalledWith({
        name: "atelie",
        instagramId: "17841400000000002",
        signupId: SIGNUP_ID,
      });
    });

    it("goes back from the list to the button, and forgets the login", async () => {
      facebook.loginWithFacebook.mockResolvedValue(LISTED);
      devices.listSignupNumbers.mockResolvedValue({
        signupId: SIGNUP_ID,
        numbers: NUMBERS,
      });
      render();
      await chooseOfficial();
      await logInWithFacebook();
      await waitFor(() => expect(step("choose")).not.toBeNull());

      await userEvent.click(await button("Voltar"));
      expect(step("choose")).toBeNull();
      expect(step("guide")).not.toBeNull();
      expect(await button("Logar com Facebook")).toBeEnabled();
      expect(devices.signupOfficial).not.toHaveBeenCalled();

      // From the button, "Voltar" is the way back to the channels.
      await userEvent.click(await button("Voltar"));
      expect(await button(/^WhatsApp · API oficial/)).toBeInTheDocument();
    });

    it("connects the only Instagram account of the login, named after it", async () => {
      facebook.loginWithFacebook.mockResolvedValue(LISTED);
      devices.listSignupInstagramAccounts.mockResolvedValue({
        signupId: SIGNUP_ID,
        accounts: [ACCOUNTS[0]],
      });
      devices.signupInstagram.mockResolvedValue(CREATED);
      render();
      await chooseInstagram();
      await logInWithFacebook();

      await expectSecret();
      // One account: nothing to choose.
      expect(step("choose")).toBeNull();
      expect(
        document.querySelectorAll('[data-cy="meta-next-steps"] li'),
      ).toHaveLength(3);
      expect(facebook.loginWithFacebook).toHaveBeenCalledWith(
        {},
        { configId: "456", grant: "code", whatsapp: false },
      );
      expect(devices.signupInstagram).toHaveBeenCalledWith({
        name: "loja",
        instagramId: "17841400000000001",
        signupId: SIGNUP_ID,
      });
    });

    describe("a problem", () => {
      const problem = async () =>
        within(
          await waitFor(() => {
            expect(step("problem")).not.toBeNull();
            return step("problem")!;
          }),
        );

      it("shows the server's words in the modal, once, with a way back to the button", async () => {
        const refusal =
          "O login não alcança a Página do Facebook ligada a esta conta do Instagram.";
        facebook.loginWithFacebook.mockResolvedValue(LISTED);
        devices.listSignupInstagramAccounts.mockResolvedValue({
          signupId: SIGNUP_ID,
          accounts: [ACCOUNTS[0]],
        });
        devices.signupInstagram.mockRejectedValue(
          new AppError(refusal, ErrorCodes.INSTAGRAM_PAGE_NOT_FOUND, 422),
        );
        render();
        await chooseInstagram();
        await logInWithFacebook();

        const shown = await problem();
        expect(shown.getByText("Não foi possível conectar")).toBeVisible();
        expect(shown.getByText(refusal)).toBeVisible();
        // Inline only: the same failure is not also a toast.
        expect(showError).not.toHaveBeenCalled();
        expect(step("guide")).toBeNull();
        expect(mayExistNotice()).not.toBeInTheDocument();
        const retry = shown.getByRole("button", { name: "Tentar de novo" });
        expect(retry).toHaveFocus();
        expect(retry).toHaveAccessibleDescription(
          expect.stringContaining(refusal),
        );

        await userEvent.click(retry);
        expect(step("problem")).toBeNull();
        expect(step("guide")).not.toBeNull();
        expect(await button("Logar com Facebook")).toBeEnabled();
      });

      it("is also a list that could not be read", async () => {
        facebook.loginWithFacebook.mockResolvedValue(LISTED);
        devices.listSignupNumbers.mockRejectedValue(
          new AppError(
            "O login não tem permissão para gerenciar a Página.",
            ErrorCodes.INSTAGRAM_PAGE_PERMISSION_MISSING,
            422,
          ),
        );
        render();
        await chooseOfficial();
        await logInWithFacebook();

        expect(
          (await problem()).getByText(
            "O login não tem permissão para gerenciar a Página.",
          ),
        ).toBeVisible();
        expect(showError).not.toHaveBeenCalled();
        expect(devices.signupOfficial).not.toHaveBeenCalled();
      });

      it("has words of its own when the failure has none", async () => {
        facebook.loginWithFacebook.mockResolvedValue(LISTED);
        devices.listSignupNumbers.mockRejectedValue(new TypeError("boom"));
        render();
        await chooseOfficial();
        await logInWithFacebook();
        expect(
          (await problem()).getByText(
            "Algo deu errado ao conectar. Tente de novo.",
          ),
        ).toBeVisible();
      });

      it("says what an Instagram login that reaches nothing is missing", async () => {
        facebook.loginWithFacebook.mockResolvedValue(LISTED);
        devices.listSignupInstagramAccounts.mockResolvedValue({
          signupId: SIGNUP_ID,
          accounts: [],
        });
        render();
        await chooseInstagram();
        await logInWithFacebook();

        const shown = await problem();
        expect(
          shown.getByText(
            "A conta do Instagram precisa estar ligada a uma Página do Facebook que você administra, e essa Página precisa estar marcada na janela da Meta.",
          ),
        ).toBeVisible();
        expect(devices.signupInstagram).not.toHaveBeenCalled();
        await userEvent.click(
          shown.getByRole("button", { name: "Tentar de novo" }),
        );
        expect(await button("Logar com Facebook")).toBeEnabled();
      });

      it("says so when a login reaches no number", async () => {
        facebook.loginWithFacebook.mockResolvedValue(LISTED);
        devices.listSignupNumbers.mockResolvedValue({
          signupId: SIGNUP_ID,
          numbers: [],
        });
        render();
        await chooseOfficial();
        await logInWithFacebook();
        expect(
          (await problem()).getByText(/não deu acesso a nenhum número/),
        ).toBeVisible();
      });

      it("is Meta's login that did not load, loaded again on a retry", async () => {
        facebook.loadFacebookSdk.mockRejectedValueOnce(new Error("blocked"));
        render();
        await chooseOfficial();

        const shown = await problem();
        expect(shown.getByText(/O login da Meta não carregou/)).toBeVisible();
        expect(step("guide")).toBeNull();

        await userEvent.click(
          shown.getByRole("button", { name: "Tentar de novo" }),
        );
        const login = await button("Logar com Facebook");
        await waitFor(() => expect(login).toBeEnabled());
        expect(facebook.loadFacebookSdk).toHaveBeenCalledTimes(2);
      });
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

  describe("when it is not confirmed", () => {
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
      facebook.loginWithFacebook.mockResolvedValue(PICKED);
      devices.signupOfficial.mockRejectedValue(error);
      const { queryClient } = render();
      const invalidate = vi.spyOn(queryClient, "invalidateQueries");
      await chooseOfficial();
      await logInWithFacebook();

      if (isUnknown) {
        await waitFor(() => expect(mayExistNotice()).toBeInTheDocument());
        expect(screen.getByText(/exclua e cadastre de novo/)).toBeVisible();
        // Nothing refused it: back at the button, with the notice.
        expect(step("problem")).toBeNull();
        expect(await button("Logar com Facebook")).toBeEnabled();
      } else {
        await waitFor(() => expect(step("problem")).not.toBeNull());
        expect(step("problem")).toHaveTextContent(error.message);
        expect(mayExistNotice()).not.toBeInTheDocument();
      }
      expect(showError).not.toHaveBeenCalled();
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: queryKeys.devices.list(),
      });
    });

    it("goes on saying so when the number is in use in the next try", async () => {
      facebook.loginWithFacebook.mockResolvedValue(PICKED);
      devices.signupOfficial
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
      await logInWithFacebook();
      await waitFor(() => expect(mayExistNotice()).toBeInTheDocument());
      await logInWithFacebook();
      await waitFor(() =>
        expect(step("problem")).toHaveTextContent("Este número já está em uso"),
      );
      expect(mayExistNotice()).toBeInTheDocument();

      // Back to the button, then back to the channels.
      await userEvent.click(await button("Voltar"));
      expect(mayExistNotice()).toBeInTheDocument();
      await userEvent.click(await button("Voltar"));
      await chooseOfficial();
      expect(mayExistNotice()).toBeInTheDocument();
      await userEvent.click(await button("Fechar"));
      await chooseOfficial();
      expect(mayExistNotice()).not.toBeInTheDocument();
    });
  });

  it("says when this server has no official API", async () => {
    devices.getOfficialSetup.mockResolvedValue({ ...SETUP, enabled: false });
    render();
    await screen.findByText(/Não está configurado neste servidor/);
    expect(await button(/^WhatsApp · API oficial/)).toBeDisabled();
    expect(await button(/^WhatsApp Conecte/)).toBeEnabled();
  });

  it("a failed check does not block the official option, and offers a retry", async () => {
    devices.getOfficialSetup.mockRejectedValueOnce(new Error("offline"));
    render();
    await chooseOfficial();
    expect(
      await screen.findByText("Não foi possível carregar o login da Meta."),
    ).toBeInTheDocument();
    await userEvent.click(await button("Tentar novamente"));
    expect(await button("Logar com Facebook")).toBeInTheDocument();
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
    it("cannot be chosen when this server has no Instagram", async () => {
      devices.getInstagramSetup.mockResolvedValue({ ...SETUP, enabled: false });
      render();
      await screen.findByText(
        /O Instagram não está configurado neste servidor/,
      );
      expect(await button(/^Instagram/)).toBeDisabled();
      expect(await button(/^WhatsApp · API oficial/)).toBeEnabled();
    });
  });
});

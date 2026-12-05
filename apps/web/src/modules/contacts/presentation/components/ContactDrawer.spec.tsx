import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppError } from "@/core/errors/AppError";
import type { Contact } from "@/modules/contacts/domain/entities/Contact";
import { makeContact, makeTag } from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const repositories = vi.hoisted(() => ({
  contacts: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    bulk: vi.fn(),
  },
  tags: { list: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { ContactDrawer } = await import("./ContactDrawer");
const { contacts } = repositories;

const VIP = makeTag({ id: "t1", label: "VIP" });
const LEADS = makeTag({ id: "t2", label: "Leads", color: "blue" });

const render = (
  contact: Contact | null = null,
  { tags = [VIP, LEADS], areTagsLoaded = true } = {},
) => {
  const onClose = vi.fn();
  const onManageTags = vi.fn();
  renderWithProviders(
    <ContactDrawer
      isOpen
      onClose={onClose}
      contact={contact}
      tags={tags}
      areTagsLoaded={areTagsLoaded}
      onManageTags={onManageTags}
    />,
  );
  return { onClose, onManageTags };
};

const field = (name: string) => screen.findByLabelText(name);

beforeEach(() => {
  vi.resetAllMocks();
  contacts.create.mockResolvedValue(makeContact());
  contacts.update.mockResolvedValue(makeContact());
  contacts.delete.mockResolvedValue(undefined);
});

describe("ContactDrawer", () => {
  it("needs a name and an e-mail or a phone", async () => {
    render();
    await userEvent.click(
      await screen.findByRole("button", { name: "Criar contato" }),
    );

    expect(await screen.findByText("Informe o nome")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Precisa de pelo menos e-mail ou telefone",
    );
    expect(contacts.create).not.toHaveBeenCalled();
  });

  it("creates a contact with its phone, country and tags", async () => {
    const { onClose } = render();
    await userEvent.type(await field("Nome"), "Ana Souza");
    await userEvent.type(await field("Telefone"), "(48) 99102-3381");
    await userEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "VIP" }));
    expect(
      screen.getByRole("button", { name: "Remover a tag VIP" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Criar contato" }));

    await waitFor(() =>
      expect(contacts.create).toHaveBeenCalledWith({
        name: "Ana Souza",
        phone: { number: "(48) 99102-3381", country: "BR" },
        tagIds: ["t1"],
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("reads the phone in the country chosen", async () => {
    render();
    await userEvent.type(await field("Nome"), "John");
    await userEvent.selectOptions(await field("País do telefone"), "US");
    await userEvent.type(await field("Telefone"), "212 555 0123");
    await userEvent.click(screen.getByRole("button", { name: "Criar contato" }));

    await waitFor(() =>
      expect(contacts.create).toHaveBeenCalledWith({
        name: "John",
        phone: { number: "212 555 0123", country: "US" },
      }),
    );
  });

  it.each([
    ["CONTACT_EMAIL_TAKEN", "Outro contato já tem este e-mail"],
    ["CONTACT_INVALID_PHONE", "Telefone inválido para o país escolhido"],
    ["CONTACT_PHONE_TAKEN", "Outro contato já tem este telefone"],
  ])("says %s beside its field", async (code, text) => {
    contacts.create.mockRejectedValue(new AppError("Refused", code, 409));
    const { onClose } = render();
    await userEvent.type(await field("Nome"), "Ana");
    await userEvent.type(await field("E-mail"), "ana@exemplo.com");
    await userEvent.type(await field("Telefone"), "48991023381");
    await userEvent.click(screen.getByRole("button", { name: "Criar contato" }));

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows a saved contact with its origin and saves only what changed", async () => {
    const contact = makeContact({
      source: "MCP",
      tags: [VIP],
    });
    const { onClose } = render(contact);
    expect(await screen.findByText("Origem")).toBeInTheDocument();
    expect(screen.getByText("MCP")).toBeInTheDocument();
    expect(screen.getByText("Criado em")).toBeInTheDocument();
    expect(screen.getByText("Atualizado em")).toBeInTheDocument();
    expect(await field("Telefone")).toHaveValue("(48) 99102-3381");
    // Nothing changed yet.
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();

    await userEvent.clear(await field("E-mail"));
    await userEvent.click(
      screen.getByRole("button", { name: "Remover a tag VIP" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() =>
      expect(contacts.update).toHaveBeenCalledWith("c1", {
        email: null,
        tagIds: [],
      }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("drops a deleted tag even when no tag is left", async () => {
    render(makeContact({ tags: [VIP] }), { tags: [] });
    await userEvent.clear(await field("Nome"));
    await userEvent.type(await field("Nome"), "Bia");
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() =>
      expect(contacts.update).toHaveBeenCalledWith("c1", {
        name: "Bia",
        tagIds: [],
      }),
    );
  });

  it("keeps the tags of the contact while the tags are loading", async () => {
    render(makeContact({ tags: [VIP] }), { tags: [], areTagsLoaded: false });
    expect(
      await screen.findByRole("button", { name: "Salvar" }),
    ).toBeDisabled();
  });

  it("deletes a saved contact after the question", async () => {
    const { onClose } = render(makeContact());
    const drawer = await screen.findByRole("dialog");
    await userEvent.click(
      within(drawer).getByRole("button", { name: "Excluir" }),
    );
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent("Excluir Ana Souza?");
    await userEvent.click(
      within(question).getByRole("button", { name: "Excluir" }),
    );

    await waitFor(() => expect(contacts.delete).toHaveBeenCalledWith("c1"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("opens the tags drawer from Gerenciar tags", async () => {
    const { onManageTags } = render();
    await userEvent.click(
      await screen.findByRole("button", { name: "Gerenciar tags" }),
    );
    expect(onManageTags).toHaveBeenCalled();
  });
});

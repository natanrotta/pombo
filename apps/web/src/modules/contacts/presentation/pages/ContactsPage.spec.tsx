import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import type {
  Contact,
  ContactPage,
} from "@/modules/contacts/domain/entities/Contact";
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
  tags: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));
const toaster = vi.hoisted(() => ({ create: vi.fn(), isVisible: vi.fn() }));
vi.mock("@/components/ui/toaster", () => ({ toaster }));

const { ContactsPage } = await import("./ContactsPage");
const { contacts, tags } = repositories;

const VIP = makeTag({ id: "t1", label: "VIP", contactCount: 2 });
const LEADS = makeTag({
  id: "t2",
  label: "Leads",
  color: "blue",
  contactCount: 1,
});
const PROMO = makeTag({
  id: "t3",
  label: "Promoção",
  color: "green",
  contactCount: 1,
});

const ANA = makeContact({ tags: [VIP, LEADS, PROMO] });
const BRUNO = makeContact({
  id: "c2",
  name: "Bruno Lima",
  email: null,
  phone: null,
  source: "MCP",
  tags: [VIP],
});

const page = (
  rows: Contact[],
  overrides: Partial<ContactPage> = {},
): ContactPage => ({
  contacts: rows,
  nextCursor: null,
  total: rows.length,
  ...overrides,
});

function Location() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}
const render = (entry = "/contacts") =>
  renderWithProviders(
    <>
      <ContactsPage />
      <Location />
    </>,
    { initialEntries: [entry] },
  );

const table = () => screen.findByRole("table", { name: "Contatos" });
const rowOf = (name: string) =>
  screen
    .getAllByRole("row")
    .find(
      (row) =>
        row.getAttribute("data-cy") === "data-table-row" &&
        row.textContent?.includes(name),
    ) as HTMLElement;
const lastQuery = () => contacts.list.mock.lastCall?.[0];
const location = () => screen.getByTestId("location").textContent;
const byCy = (cy: string) =>
  document.querySelector<HTMLElement>(`[data-cy="${cy}"]`) as HTMLElement;

beforeEach(() => {
  vi.resetAllMocks();
  tags.list.mockResolvedValue([VIP, LEADS, PROMO]);
  contacts.list.mockResolvedValue(page([ANA, BRUNO]));
  contacts.bulk.mockImplementation(({ contactIds }: { contactIds: string[] }) =>
    Promise.resolve({ affected: contactIds.length }),
  );
});

describe("ContactsPage", () => {
  it("lists the contacts with their e-mail, phone, tags and total", async () => {
    render();
    await table();
    expect(contacts.list).toHaveBeenCalledWith({}, expect.anything());
    expect(
      screen.getByText("Todos os contatos").parentElement,
    ).toHaveTextContent("2");

    const ana = rowOf("Ana Souza");
    expect(ana).toHaveTextContent("ana@exemplo.com");
    expect(ana).toHaveTextContent("(48) 99102-3381");
    expect(ana).toHaveTextContent("VIP");
    expect(ana).toHaveTextContent("Leads");
    // The third is "+1", and named only to a screen reader.
    expect(within(ana).getByText("+1")).toBeInTheDocument();
    expect(within(ana).getByText("Também: Promoção")).toBeInTheDocument();
    expect(rowOf("Bruno Lima")).toHaveTextContent("Sem e-mail");
  });

  it("searches by a phone typed in any way, never in the URL", async () => {
    render();
    await table();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Buscar contatos" }),
      "(48) 9910",
    );

    await waitFor(() =>
      expect(lastQuery()).toEqual({ search: "(48) 9910" }),
    );
    expect(location()).toBe("/contacts");
  });

  it("filters by two tags, any or all, and writes it to the URL", async () => {
    render();
    await table();
    await userEvent.click(byCy("contacts-tags-filter"));
    await userEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: /Leads/ }),
    );
    await userEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: /VIP/ }),
    );
    await userEvent.click(
      screen.getByRole("menuitemradio", { name: "Todas as tags" }),
    );

    await waitFor(() =>
      expect(lastQuery()).toEqual({ tagIds: ["t1", "t2"], tagMatch: "all" }),
    );
    expect(location()).toBe("/contacts?tag=t2&tag=t1&match=all");
    expect(byCy("contacts-tags-filter")).toHaveTextContent("2 tags");
  });

  it("filters by e-mail through the URL", async () => {
    render();
    await table();
    await userEvent.click(byCy("contacts-email-filter"));
    await userEvent.click(
      await screen.findByRole("menuitemradio", { name: "Sem e-mail" }),
    );

    await waitFor(() => expect(lastQuery()).toEqual({ email: "without" }));
    expect(location()).toBe("/contacts?email=without");
  });

  it("reads the filters of a shared link, the period included", async () => {
    render("/contacts?tag=t1&match=all&from=2026-11-01&to=2026-11-15");
    await table();

    expect(lastQuery()).toEqual({
      tagIds: ["t1"],
      tagMatch: "all",
      createdFrom: new Date(2026, 10, 1).toISOString(),
      createdTo: new Date(new Date(2026, 10, 16).getTime() - 1).toISOString(),
    });
    expect(byCy("contacts-created-filter")).toHaveTextContent(
      "01/11/2026 – 15/11/2026",
    );
    expect(screen.getByText("Contatos filtrados")).toBeInTheDocument();
  });

  it("clears the period", async () => {
    render("/contacts?from=2026-11-01");
    await table();
    await userEvent.click(byCy("contacts-created-filter"));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Limpar" }),
    );

    await waitFor(() => expect(location()).toBe("/contacts"));
    await waitFor(() => expect(lastQuery()).toEqual({}));
  });

  it("drops a tag of the URL that the account no longer has", async () => {
    render("/contacts?tag=gone&tag=t2");
    await table();
    expect(lastQuery()).toEqual({ tagIds: ["t2"], tagMatch: "any" });
    // Never asked with the unknown tag.
    for (const [query] of contacts.list.mock.calls) {
      expect(query.tagIds ?? []).not.toContain("gone");
    }
  });

  it("tags twenty contacts at once from the selection bar", async () => {
    const twenty = Array.from({ length: 20 }, (_, index) =>
      makeContact({ id: `c${index}`, name: `Pessoa ${index}`, email: null }),
    );
    contacts.list.mockResolvedValue(page(twenty));
    render();
    await table();

    await userEvent.click(
      screen.getByRole("checkbox", {
        name: "Selecionar todos os contatos da lista",
      }),
    );
    const bar = screen.getByRole("region", {
      name: "Ações nos contatos selecionados",
    });
    expect(bar).toHaveTextContent("20 selecionados");
    await userEvent.click(
      within(bar).getByRole("button", { name: /Aplicar tag/ }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "VIP" }));

    await waitFor(() =>
      expect(contacts.bulk).toHaveBeenCalledWith({
        contactIds: twenty.map(({ id }) => id),
        action: "addTag",
        tagId: "t1",
      }),
    );
    await waitFor(() =>
      expect(toaster.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "success",
          title: "Tag aplicada a 20 contatos",
        }),
      ),
    );
  });

  it("asks before deleting the selected contacts", async () => {
    render();
    await table();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Selecionar Ana Souza" }),
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Selecionar Bruno Lima" }),
    );
    const bar = screen.getByRole("region", {
      name: "Ações nos contatos selecionados",
    });
    await userEvent.click(within(bar).getByRole("button", { name: "Excluir" }));
    expect(contacts.bulk).not.toHaveBeenCalled();

    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent("Excluir 2 contatos?");
    await userEvent.click(
      within(question).getByRole("button", { name: "Excluir" }),
    );
    await waitFor(() =>
      expect(contacts.bulk).toHaveBeenCalledWith({
        contactIds: ["c1", "c2"],
        action: "delete",
      }),
    );
  });

  it("opens an imported contact with its origin", async () => {
    render();
    await table();
    await userEvent.click(rowOf("Bruno Lima"));

    const drawer = await screen.findByRole("dialog");
    expect(within(drawer).getByText("Origem")).toBeInTheDocument();
    expect(within(drawer).getByText("MCP")).toBeInTheDocument();
  });

  it("forgets an edit that was cancelled when the contact opens again", async () => {
    render();
    await table();
    await userEvent.click(rowOf("Bruno Lima"));
    const name = await screen.findByLabelText("Nome");
    await userEvent.clear(name);
    await userEvent.type(name, "Outro nome");
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(rowOf("Bruno Lima"));
    expect(await screen.findByLabelText("Nome")).toHaveValue("Bruno Lima");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });

  it("opens a contact again with the data its row has now", async () => {
    render();
    await table();
    await userEvent.click(rowOf("Bruno Lima"));
    await screen.findByLabelText("Nome");
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // A bulk action gives Bruno the tag Leads; the list is read again.
    contacts.list.mockResolvedValue(
      page([ANA, { ...BRUNO, tags: [VIP, LEADS] }]),
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Selecionar Bruno Lima" }),
    );
    const bar = screen.getByRole("region", {
      name: "Ações nos contatos selecionados",
    });
    await userEvent.click(
      within(bar).getByRole("button", { name: /Aplicar tag/ }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Leads" }),
    );
    await waitFor(() =>
      expect(rowOf("Bruno Lima")).toHaveTextContent("Leads"),
    );

    await userEvent.click(rowOf("Bruno Lima"));
    expect(
      await screen.findByRole("button", { name: "Remover a tag Leads" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });

  it("counts only the selected contacts still on the list", async () => {
    render("/contacts?tag=t1");
    await table();
    await userEvent.click(
      screen.getByRole("checkbox", {
        name: "Selecionar todos os contatos da lista",
      }),
    );
    const bar = screen.getByRole("region", {
      name: "Ações nos contatos selecionados",
    });
    expect(bar).toHaveTextContent("2 selecionados");

    // Bruno loses VIP and so leaves the filter; Ana stays (another refusal).
    contacts.bulk.mockResolvedValue({ affected: 1 });
    contacts.list.mockResolvedValue(page([ANA]));
    await userEvent.click(
      within(bar).getByRole("button", { name: /Remover tag/ }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "VIP" }));

    await waitFor(() => expect(rowOf("Bruno Lima")).toBeUndefined());
    expect(
      screen.getByRole("region", { name: "Ações nos contatos selecionados" }),
    ).toHaveTextContent("1 selecionado");
  });

  it("drops a contact deleted in its drawer from the selection", async () => {
    render();
    await table();
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Selecionar Ana Souza" }),
    );
    await userEvent.click(
      screen.getByRole("checkbox", { name: "Selecionar Bruno Lima" }),
    );
    contacts.delete.mockResolvedValue(undefined);
    contacts.list.mockResolvedValue(page([ANA]));
    await userEvent.click(rowOf("Bruno Lima"));
    const drawer = await screen.findByRole("dialog");
    await userEvent.click(
      within(drawer).getByRole("button", { name: "Excluir" }),
    );
    // jsdom: with the page under it, the nested question is left aria-hidden
    // by the layers of the drawer; it is still the one on top.
    const question = await screen.findByRole("alertdialog", { hidden: true });
    await userEvent.click(
      within(question).getByRole("button", { name: "Excluir", hidden: true }),
    );

    await waitFor(() => expect(rowOf("Bruno Lima")).toBeUndefined());
    expect(
      screen.getByRole("region", { name: "Ações nos contatos selecionados" }),
    ).toHaveTextContent("1 selecionado");
  });

  it("loads the next page with the cursor", async () => {
    contacts.list
      .mockResolvedValueOnce(page([ANA], { nextCursor: "next", total: 2 }))
      .mockResolvedValueOnce(page([BRUNO], { total: 2 }));
    render();
    await table();
    await userEvent.click(
      screen.getByRole("button", { name: "Carregar mais" }),
    );

    await waitFor(() => expect(lastQuery()).toEqual({ cursor: "next" }));
    expect(await screen.findByText("Bruno Lima")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Carregar mais" })).toBeNull();
  });

  it("invites to create the first contact when there is none", async () => {
    contacts.list.mockResolvedValue(page([]));
    render();
    expect(
      await screen.findByText("Nenhum contato ainda"),
    ).toBeInTheDocument();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppError } from "@/core/errors/AppError";
import { makeTag } from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const repositories = vi.hoisted(() => ({
  tags: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  contacts: { list: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { TagsDrawer } = await import("./TagsDrawer");
const { tags } = repositories;

const VIP = makeTag({ id: "t1", label: "VIP", color: "pink", contactCount: 10 });
const LEAD = makeTag({ id: "t2", label: "Leads", color: "blue", contactCount: 0 });

const render = () =>
  renderWithProviders(
    <TagsDrawer isOpen onClose={vi.fn()} tags={[VIP, LEAD]} isLoading={false} />,
  );

beforeEach(() => {
  vi.resetAllMocks();
  tags.create.mockResolvedValue(makeTag({ id: "t3" }));
  tags.update.mockResolvedValue(VIP);
  tags.delete.mockResolvedValue(undefined);
});

describe("TagsDrawer", () => {
  it("lists the tags with their counts and finds one by name", async () => {
    render();
    const list = await screen.findByRole("list", { name: "Tags" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("10 contatos")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Buscar tags"), "lea");
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByText("Leads")).toBeInTheDocument();
  });

  it("creates a tag with the color picked", async () => {
    render();
    await userEvent.click(await screen.findByRole("button", { name: "Nova tag" }));
    await userEvent.type(screen.getByLabelText("Nome da nova tag"), "Clientes");
    await userEvent.click(screen.getByRole("button", { name: "Verde" }));
    expect(screen.getByRole("button", { name: "Verde" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: "Criar tag" }));

    await waitFor(() =>
      expect(tags.create).toHaveBeenCalledWith({
        label: "Clientes",
        color: "green",
      }),
    );
  });

  it("says a taken label beside the field", async () => {
    tags.create.mockRejectedValue(
      new AppError("Taken", "TAG_LABEL_TAKEN", 409),
    );
    render();
    await userEvent.click(await screen.findByRole("button", { name: "Nova tag" }));
    await userEvent.type(screen.getByLabelText("Nome da nova tag"), "vip");
    await userEvent.click(screen.getByRole("button", { name: "Criar tag" }));

    expect(
      await screen.findByText("Já existe uma tag com este nome"),
    ).toBeInTheDocument();
  });

  it("renames a tag in place", async () => {
    render();
    await userEvent.click(
      await screen.findByRole("button", { name: "Renomear VIP" }),
    );
    const field = screen.getByLabelText("Nome da tag");
    await userEvent.clear(field);
    await userEvent.type(field, "Clientes VIP{Enter}");

    await waitFor(() =>
      expect(tags.update).toHaveBeenCalledWith("t1", { label: "Clientes VIP" }),
    );
  });

  it("changes the color from the palette of the dot", async () => {
    render();
    await userEvent.click(
      await screen.findByRole("button", { name: "Mudar a cor de VIP" }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Celeste" }));

    await waitFor(() =>
      expect(tags.update).toHaveBeenCalledWith("t1", { color: "sky" }),
    );
  });

  it("asks in the row before deleting, saying how many contacts lose it", async () => {
    render();
    await userEvent.click(
      await screen.findByRole("button", { name: "Excluir VIP" }),
    );
    const question = screen.getByRole("group", {
      name: "Excluir a tag VIP?",
    });
    expect(within(question).getByText("Sai de 10 contatos.")).toBeInTheDocument();
    expect(tags.delete).not.toHaveBeenCalled();

    await userEvent.click(
      within(question).getByRole("button", { name: "Excluir" }),
    );
    await waitFor(() =>
      expect(tags.delete).toHaveBeenCalledWith("t1"),
    );
  });

  it("says when no contact has the tag", async () => {
    render();
    await userEvent.click(
      await screen.findByRole("button", { name: "Excluir Leads" }),
    );
    expect(
      screen.getByText("Nenhum contato tem esta tag."),
    ).toBeInTheDocument();
  });
});

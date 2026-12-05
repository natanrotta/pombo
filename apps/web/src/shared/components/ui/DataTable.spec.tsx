import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { DataTable, type DataTableColumn } from "./DataTable";

interface Row {
  id: string;
  name: string;
}

const COLUMNS: DataTableColumn<Row>[] = [
  { key: "name", header: "Nome", render: (row) => row.name },
];
const ROWS: Row[] = [
  { id: "1", name: "Atendimento" },
  { id: "2", name: "Vendas" },
];

describe("DataTable", () => {
  it("is a named table with a header and one row per item", () => {
    renderWithProviders(
      <DataTable
        ariaLabel="Dispositivos"
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(row) => row.id}
      />,
    );

    const table = screen.getByRole("table", { name: "Dispositivos" });
    expect(
      within(table).getByRole("columnheader", { name: "Nome" }),
    ).toBeInTheDocument();
    expect(within(table).getAllByRole("row")).toHaveLength(3);
  });

  it("opens a row on click, Enter and Space", async () => {
    const onRowClick = vi.fn();
    renderWithProviders(
      <DataTable
        ariaLabel="Dispositivos"
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(row) => row.id}
        onRowClick={onRowClick}
      />,
    );
    const [, first, second] = screen.getAllByRole("row");

    await userEvent.click(first);
    expect(onRowClick).toHaveBeenLastCalledWith(ROWS[0]);

    second.focus();
    await userEvent.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenLastCalledWith(ROWS[1]);

    await userEvent.keyboard(" ");
    expect(onRowClick).toHaveBeenCalledTimes(3);
  });

  it("marks the selected row", () => {
    renderWithProviders(
      <DataTable
        ariaLabel="Dispositivos"
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(row) => row.id}
        selectedId="2"
      />,
    );

    const [, first, second] = screen.getAllByRole("row");
    // A row of a `table` cannot carry `aria-selected`: it is said in words.
    expect(second).toHaveTextContent(/^Selecionado:/);
    expect(first).not.toHaveTextContent("Selecionado");
    expect(second).not.toHaveAttribute("aria-selected");
    expect(second).toHaveAttribute("data-selected", "true");
  });

  it("shows the empty state instead of rows", () => {
    renderWithProviders(
      <DataTable
        ariaLabel="Dispositivos"
        columns={COLUMNS}
        rows={[]}
        getRowId={(row) => row.id}
        empty={<p>Nada aqui</p>}
      />,
    );

    expect(screen.getByText("Nada aqui")).toBeInTheDocument();
  });

  it("splits the rows under named groups", () => {
    renderWithProviders(
      <DataTable
        ariaLabel="Dispositivos"
        columns={COLUMNS}
        rows={ROWS}
        groups={[
          { key: "a", label: "WhatsApp", rows: [ROWS[0]] },
          { key: "b", label: "Instagram", rows: [ROWS[1]] },
        ]}
        getRowId={(row) => row.id}
      />,
    );

    const whatsapp = screen.getByRole("rowgroup", { name: "WhatsApp" });
    expect(within(whatsapp).getByText("Atendimento")).toBeInTheDocument();
    expect(within(whatsapp).queryByText("Vendas")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("rowgroup", { name: "Instagram" })).getByText(
        "Vendas",
      ),
    ).toBeInTheDocument();
  });

  it("tells when a row is pointed at or focused", async () => {
    const onRowHover = vi.fn();
    renderWithProviders(
      <DataTable
        ariaLabel="Dispositivos"
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(row) => row.id}
        onRowClick={vi.fn()}
        onRowHover={onRowHover}
      />,
    );
    const [, first, second] = screen.getAllByRole("row");

    await userEvent.hover(first);
    expect(onRowHover).toHaveBeenLastCalledWith(ROWS[0]);
    second.focus();
    expect(onRowHover).toHaveBeenLastCalledWith(ROWS[1]);
  });

  it("draws a footer after the last row, inside the table", () => {
    renderWithProviders(
      <DataTable
        ariaLabel="Dispositivos"
        columns={COLUMNS}
        rows={ROWS}
        getRowId={(row) => row.id}
        footer={<span>Carregando mais</span>}
      />,
    );

    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(rows[3]).toHaveTextContent("Carregando mais");
  });
});

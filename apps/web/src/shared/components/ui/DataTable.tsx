import { type KeyboardEvent, type ReactNode } from "react";
import { Box, chakra, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";

export interface DataTableColumn<Row> {
  key: string;
  header: ReactNode;
  /** A CSS grid track: `minmax(0, 1fr)`, `120px`, `auto`. Defaults to `minmax(0, 1fr)`. */
  width?: string;
  align?: "start" | "end" | "center";
  render: (row: Row) => ReactNode;
}

interface DataTableProps<Row> {
  columns: DataTableColumn<Row>[];
  rows: Row[];
  getRowId: (row: Row) => string;
  /** The accessible name of the table. */
  ariaLabel: string;
  /** Makes a row a button: click, Enter or Space. */
  onRowClick?: (row: Row) => void;
  /** The row drawn as selected (an ink bar on its left edge). A screen reader
   *  hears "Selecionado" in its first cell: `aria-selected` is not allowed on
   *  a row of a `table` (only of a `grid`). */
  selectedId?: string | null;
  /** Actions that appear on hover and keyboard focus, at the end of the row. */
  renderRowActions?: (row: Row) => ReactNode;
  /** Row height (`.tr`). */
  rowHeight?: string;
  /** Shown instead of the rows when there is none. */
  empty?: ReactNode;
}

const ALIGN = {
  start: "flex-start",
  end: "flex-end",
  center: "center",
} as const;

/**
 * The table (`.th` / `.tr`): grid rows split by hairlines under a header band
 * that stays in place while the rows scroll. Give the parent a height (the
 * panel inside a page that never scrolls) and the table scrolls inside it.
 */
export function DataTable<Row>({
  columns,
  rows,
  getRowId,
  ariaLabel,
  onRowClick,
  selectedId,
  renderRowActions,
  rowHeight = "52px",
  empty,
}: DataTableProps<Row>) {
  const { t } = useTranslation("common");
  const template = [
    ...columns.map((column) => column.width ?? "minmax(0, 1fr)"),
    ...(renderRowActions ? ["auto"] : []),
  ].join(" ");

  const gridRow = {
    display: "grid",
    gridTemplateColumns: template,
    alignItems: "center",
    gap: "4",
    px: "5",
  } as const;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>, row: Row) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onRowClick?.(row);
    }
  };

  return (
    <Box
      role="table"
      aria-label={ariaLabel}
      data-cy="data-table"
      overflow="auto"
      flex="1"
      minH={0}
      position="relative"
    >
      <Box
        role="row"
        {...gridRow}
        position="sticky"
        top={0}
        zIndex={1}
        h="34px"
        bg="bg.sunken"
        borderBottomWidth="1px"
        borderColor="border.subtle"
        fontSize="xs"
        color="text.muted"
      >
        {columns.map((column) => (
          <Flex
            key={column.key}
            role="columnheader"
            justify={ALIGN[column.align ?? "start"]}
            minW={0}
            truncate
          >
            {column.header}
          </Flex>
        ))}
        {renderRowActions ? <Box role="columnheader" aria-hidden /> : null}
      </Box>

      {rows.length === 0 && empty ? (
        <Box role="row">
          <Box role="cell">{empty}</Box>
        </Box>
      ) : null}

      {rows.map((row) => {
        const id = getRowId(row);
        const isSelected = id === selectedId;
        return (
          <Box
            key={id}
            role="row"
            data-cy="data-table-row"
            data-selected={isSelected || undefined}
            tabIndex={onRowClick ? 0 : undefined}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
            onKeyDown={
              onRowClick ? (event) => handleKeyDown(event, row) : undefined
            }
            className="group"
            {...gridRow}
            minH={rowHeight}
            borderBottomWidth="1px"
            borderColor="border.subtle"
            cursor={onRowClick ? "pointer" : undefined}
            bg={isSelected ? "bg.muted" : undefined}
            boxShadow={
              isSelected ? "inset 2px 0 0 {colors.text.primary}" : undefined
            }
            transition="background-color 120ms ease"
            _hover={{ bg: "bg.muted" }}
            _last={{ borderBottomWidth: 0 }}
            _focusVisible={{
              outline: "2px solid",
              outlineColor: "border.brand",
              outlineOffset: "-2px",
            }}
          >
            {columns.map((column, index) => (
              <Flex
                key={column.key}
                role="cell"
                justify={ALIGN[column.align ?? "start"]}
                align="center"
                minW={0}
                fontSize="sm"
                color="text.primary"
              >
                {isSelected && index === 0 ? (
                  <chakra.span srOnly>{`${t("table.selected")}: `}</chakra.span>
                ) : null}
                {column.render(row)}
              </Flex>
            ))}
            {renderRowActions ? (
              <Flex
                role="cell"
                justify="flex-end"
                gap="1"
                // Revealed on hover and on keyboard focus; always there on touch.
                opacity={{ base: 1, md: 0 }}
                _groupHover={{ opacity: 1 }}
                _groupFocusWithin={{ opacity: 1 }}
                transition="opacity 150ms ease"
                onClick={(event) => event.stopPropagation()}
              >
                {renderRowActions(row)}
              </Flex>
            ) : null}
          </Box>
        );
      })}
    </Box>
  );
}

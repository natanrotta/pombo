import { memo, useMemo, type ReactNode } from "react";
import { Box, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Checkbox } from "@/components/ui/checkbox";
import type { Contact } from "@/modules/contacts/domain/entities/Contact";
import { ContactTagsCell } from "@/modules/contacts/presentation/components/ContactTagsCell";
import { LoadMoreFooter } from "@/modules/contacts/presentation/components/LoadMoreFooter";
import { FiEdit2, FiTrash2 } from "@/shared/components/icons";
import { ActionMenu } from "@/shared/components/ui/ActionMenu";
import { ChatAvatar } from "@/shared/components/ui/ChatAvatar";
import {
  DataTable,
  type DataTableColumn,
} from "@/shared/components/ui/DataTable";
import { formatShortDate } from "@/shared/utils/date";
import { rowMenuPlacement } from "@/shared/utils/menuPlacement";
import { formatFullPhone } from "@/shared/utils/phone";

interface ContactsTableProps {
  contacts: Contact[];
  selectedIds: ReadonlySet<string>;
  onToggle: (id: string) => void;
  /** Selects every row on screen, or none when they all are. */
  onToggleAll: () => void;
  onOpen: (contact: Contact) => void;
  onDelete: (contact: Contact) => void;
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
  /** Shown in place of the rows when the filters leave none. */
  empty?: ReactNode;
}

const getRowId = (contact: Contact) => contact.id;

/** A checkbox in a row that opens on click: the click stays with the box. */
function SelectBox({
  checked,
  label,
  onChange,
}: {
  checked: boolean | "indeterminate";
  label: string;
  onChange: () => void;
}) {
  return (
    <Box
      display="inline-flex"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Checkbox
        size="sm"
        colorPalette="brand"
        checked={checked}
        onCheckedChange={onChange}
        inputProps={{ "aria-label": label }}
      />
    </Box>
  );
}

/**
 * The contacts (`.tbl` of Contatos): a box to select, the avatar and name,
 * e-mail, phone, up to two tags, the day it was created and a menu. A row
 * opens the contact. More rows load as the end comes into view.
 */
export const ContactsTable = memo(function ContactsTable({
  contacts,
  selectedIds,
  onToggle,
  onToggleAll,
  onOpen,
  onDelete,
  hasMore,
  isLoadingMore,
  onLoadMore,
  empty,
}: ContactsTableProps) {
  const { t } = useTranslation("contacts");

  const selectedOnScreen = contacts.filter(({ id }) =>
    selectedIds.has(id),
  ).length;
  const allState: boolean | "indeterminate" =
    selectedOnScreen === 0
      ? false
      : selectedOnScreen === contacts.length
        ? true
        : "indeterminate";

  const columns = useMemo<DataTableColumn<Contact>[]>(
    () => [
      {
        key: "select",
        header:
          contacts.length > 0 ? (
            <SelectBox
              checked={allState}
              label={t("table.selectAll")}
              onChange={onToggleAll}
            />
          ) : null,
        width: "20px",
        render: (contact) => (
          <SelectBox
            checked={selectedIds.has(contact.id)}
            label={t("table.select", { name: contact.name })}
            onChange={() => onToggle(contact.id)}
          />
        ),
      },
      {
        key: "name",
        header: t("table.name"),
        width: "minmax(180px, 1.6fr)",
        render: (contact) => (
          <Flex align="center" gap="3" minW={0}>
            <ChatAvatar name={contact.name} />
            <Text fontWeight="500" truncate>
              {contact.name}
            </Text>
          </Flex>
        ),
      },
      {
        key: "email",
        header: t("table.email"),
        width: "minmax(160px, 1.4fr)",
        render: (contact) =>
          contact.email ? (
            <Text color="text.secondary" truncate>
              {contact.email}
            </Text>
          ) : (
            <Text color="text.muted">{t("table.noEmail")}</Text>
          ),
      },
      {
        key: "phone",
        header: t("table.phone"),
        width: "150px",
        render: (contact) =>
          contact.phone ? (
            <Text textStyle="numeric" color="text.secondary" truncate>
              {formatFullPhone(contact.phone.e164)}
            </Text>
          ) : (
            <Text color="text.muted">—</Text>
          ),
      },
      {
        key: "tags",
        header: t("table.tags"),
        width: "minmax(140px, 1.2fr)",
        render: (contact) => <ContactTagsCell tags={contact.tags} />,
      },
      {
        key: "created",
        header: t("table.createdAt"),
        width: "100px",
        render: (contact) => (
          <Text textStyle="numeric" fontSize="sm" color="text.secondary">
            {formatShortDate(contact.createdAt)}
          </Text>
        ),
      },
    ],
    [allState, contacts.length, onToggle, onToggleAll, selectedIds, t],
  );

  return (
    <DataTable
      columns={columns}
      rows={contacts}
      getRowId={getRowId}
      ariaLabel={t("table.label")}
      onRowClick={onOpen}
      rowHeight="56px"
      minWidth="880px"
      empty={empty}
      renderRowActions={(contact) => (
        <ActionMenu
          triggerLabel={t("table.actions", { name: contact.name })}
          placement={rowMenuPlacement(
            contacts.indexOf(contact),
            contacts.length,
          )}
          items={[
            {
              label: t("actions.edit"),
              icon: FiEdit2,
              onClick: () => onOpen(contact),
            },
            {
              label: t("actions.delete"),
              icon: FiTrash2,
              onClick: () => onDelete(contact),
              isDanger: true,
            },
          ]}
        />
      )}
      footer={
        hasMore ? (
          <LoadMoreFooter isLoading={isLoadingMore} onLoadMore={onLoadMore} />
        ) : null
      }
    />
  );
});

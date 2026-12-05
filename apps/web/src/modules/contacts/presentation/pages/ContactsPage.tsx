import { useCallback, useEffect, useMemo, useState } from "react";
import { Box, Button, Flex, Icon, useDisclosure } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type {
  Contact,
  ContactEmailFilter,
} from "@/modules/contacts/domain/entities/Contact";
import { BulkActionsBar } from "@/modules/contacts/presentation/components/BulkActionsBar";
import { ContactDrawer } from "@/modules/contacts/presentation/components/ContactDrawer";
import { ContactsTable } from "@/modules/contacts/presentation/components/ContactsTable";
import { CreatedFilterMenu } from "@/modules/contacts/presentation/components/CreatedFilterMenu";
import { TagsDrawer } from "@/modules/contacts/presentation/components/TagsDrawer";
import { TagsFilterMenu } from "@/modules/contacts/presentation/components/TagsFilterMenu";
import { useContactFilters } from "@/modules/contacts/presentation/hooks/useContactFilters";
import {
  useBulkContacts,
  useContactsList,
  useDeleteContact,
  type BulkContactsVariables,
} from "@/modules/contacts/presentation/hooks/useContacts";
import { useTags } from "@/modules/contacts/presentation/hooks/useTags";
import { CONTACT_EMAIL_FILTERS } from "@pingo/shared-types";
import { FiPlus, FiSearch, FiTag, FiUsers } from "@/shared/components/icons";
import { TableSkeleton } from "@/shared/components/skeletons/TableSkeleton";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { CountBadge } from "@/shared/components/ui/CountBadge";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import { FilterMenu } from "@/shared/components/ui/FilterMenu";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { Panel } from "@/shared/components/ui/Panel";
import { useNotify } from "@/shared/hooks/useNotify";

/** What the drawer of a contact shows: a new one, or a saved one as its row
 *  is now. Every opening has its own number, so the form starts again from
 *  that data (an edit that was cancelled is gone). */
type Opened = { opening: number; contact: Contact | null };

/** What waits for the question before a delete. */
type PendingDelete =
  | { kind: "one"; contact: Contact }
  | { kind: "selected"; count: number };

/**
 * Contatos: the people of the account, searched by name, e-mail or a phone
 * typed in any way, and filtered by tags (any or all), by e-mail and by the
 * day they were created (in the URL). More rows load as the list scrolls.
 * Rows are selected to tag, untag or delete many at once; a row opens the
 * contact in a drawer, and "Tags" opens the drawer of the tags.
 */
export function ContactsPage() {
  const { t } = useTranslation("contacts");
  const { showSuccess } = useNotify();

  const tagsQuery = useTags();
  const tags = useMemo(() => tagsQuery.data ?? [], [tagsQuery.data]);
  // Without the tags (they failed), a tag of the URL cannot be trusted: the
  // list goes on without it.
  const knownTagIds = useMemo(
    () =>
      tagsQuery.data
        ? new Set(tagsQuery.data.map(({ id }) => id))
        : tagsQuery.isError
          ? new Set<string>()
          : null,
    [tagsQuery.data, tagsQuery.isError],
  );
  const filters = useContactFilters(knownTagIds);
  const listQuery = useContactsList(filters.filter, filters.isReady);
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = listQuery;
  const contacts = useMemo(
    () => listQuery.data?.pages.flatMap((page) => page.contacts) ?? [],
    [listQuery.data],
  );
  const total = listQuery.data?.pages[0]?.total ?? 0;

  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Another filter is another list: what was selected may not be on it.
  const filterKey = JSON.stringify(filters.filter);
  useEffect(() => setSelectedIds(new Set()), [filterKey]);
  // Only what is on the list stays selected: a contact deleted, or one that
  // left the filter after a bulk action, is no longer counted.
  useEffect(
    () =>
      setSelectedIds((current) => {
        if (current.size === 0) return current;
        const loaded = new Set(contacts.map(({ id }) => id));
        const kept = [...current].filter((id) => loaded.has(id));
        return kept.length === current.size ? current : new Set(kept);
      }),
    [contacts],
  );

  const contactDrawer = useDisclosure();
  const tagsDrawer = useDisclosure();
  // Kept after the drawer closes: it is still on screen while it leaves.
  const [opened, setOpened] = useState<Opened>({
    opening: 0,
    contact: null,
  });
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(
    null,
  );
  const deleteContact = useDeleteContact();
  const bulk = useBulkContacts();

  const { onOpen: openContactDrawer } = contactDrawer;
  const openNew = useCallback(() => {
    setOpened((current) => ({ opening: current.opening + 1, contact: null }));
    openContactDrawer();
  }, [openContactDrawer]);
  const openContact = useCallback(
    (contact: Contact) => {
      setOpened((current) => ({ opening: current.opening + 1, contact }));
      openContactDrawer();
    },
    [openContactDrawer],
  );
  const askDelete = useCallback(
    (contact: Contact) => setPendingDelete({ kind: "one", contact }),
    [],
  );

  const toggle = useCallback(
    (id: string) =>
      setSelectedIds((current) => {
        const next = new Set(current);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    [],
  );
  const toggleAll = useCallback(
    () =>
      setSelectedIds((current) =>
        contacts.length > 0 && contacts.every(({ id }) => current.has(id))
          ? new Set()
          : new Set(contacts.map(({ id }) => id)),
      ),
    [contacts],
  );
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const runBulk = useCallback(
    (variables: Omit<BulkContactsVariables, "contactIds">) =>
      bulk.mutate(
        { ...variables, contactIds: [...selectedIds] },
        {
          onSuccess: (affected) => {
            showSuccess(t(`bulk.done.${variables.action}`, { count: affected }));
            if (variables.action === "delete") clearSelection();
          },
        },
      ),
    [bulk, clearSelection, selectedIds, showSuccess, t],
  );

  const confirmDelete = () => {
    if (!pendingDelete) return;
    if (pendingDelete.kind === "selected") {
      runBulk({ action: "delete" });
      setPendingDelete(null);
      return;
    }
    const { contact } = pendingDelete;
    deleteContact.mutate(contact.id, {
      onSuccess: () => {
        showSuccess(t("form.deleted"));
        setSelectedIds((current) => {
          const next = new Set(current);
          next.delete(contact.id);
          return next;
        });
      },
      onSettled: () => setPendingDelete(null),
    });
  };

  const emailOptions = useMemo(
    () =>
      CONTACT_EMAIL_FILTERS.map((value) => ({
        value,
        label: t(`filter.emailOption.${value}`),
      })),
    [t],
  );

  const renderBody = () => {
    if (listQuery.isError && !listQuery.data) {
      return (
        <EmptyState
          icon={FiUsers}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={t("error.retry")}
          onAction={() => void listQuery.refetch()}
          size="sm"
        />
      );
    }
    if (!listQuery.data) return <TableSkeleton rows={8} columns={6} />;
    if (contacts.length === 0 && !filters.isFiltered) {
      return (
        <EmptyState
          icon={FiUsers}
          title={t("empty.title")}
          description={t("empty.description")}
          actionLabel={t("newContact")}
          onAction={openNew}
          size="sm"
        />
      );
    }
    return (
      <Box
        display="flex"
        flexDirection="column"
        flex="1"
        minH={0}
        opacity={listQuery.isPlaceholderData ? 0.6 : 1}
        transition="opacity 150ms ease"
      >
        <ContactsTable
          contacts={contacts}
          selectedIds={selectedIds}
          onToggle={toggle}
          onToggleAll={toggleAll}
          onOpen={openContact}
          onDelete={askDelete}
          hasMore={Boolean(hasNextPage)}
          isLoadingMore={isFetchingNextPage}
          onLoadMore={loadMore}
          empty={
            <EmptyState
              icon={FiSearch}
              title={t("noResults.title")}
              description={t("noResults.description")}
              actionLabel={t("noResults.clear")}
              onAction={filters.clear}
              size="sm"
            />
          }
        />
      </Box>
    );
  };

  return (
    <>
      <PageHeader
        icon={FiUsers}
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Box w={{ base: "full", md: "260px" }} role="search">
              <FilterBar
                size="sm"
                searchValue={filters.search}
                onSearchChange={filters.setSearch}
                searchPlaceholder={t("searchPlaceholder")}
                searchLabel={t("searchLabel")}
              />
            </Box>
            <Button
              variant="outline"
              size="sm"
              onClick={tagsDrawer.onOpen}
              aria-expanded={tagsDrawer.open}
              data-cy="contacts-open-tags"
            >
              <Icon boxSize={3.5} aria-hidden>
                <FiTag />
              </Icon>
              {t("tags.open")}
            </Button>
            <Button size="sm" onClick={openNew} data-cy="contacts-new">
              <Icon boxSize={3.5} aria-hidden>
                <FiPlus />
              </Icon>
              {t("newContact")}
            </Button>
          </>
        }
      />

      <Panel
        title={
          <Flex as="span" align="center" gap="2">
            {t(filters.isFiltered ? "list.filtered" : "list.all")}
            <CountBadge
              count={total}
              max={Number.MAX_SAFE_INTEGER}
              variant="subtle"
              ariaLabel={t("list.count", { count: total })}
            />
          </Flex>
        }
        actions={
          <>
            <TagsFilterMenu
              tags={tags}
              tagIds={filters.tagIds}
              tagMatch={filters.tagMatch}
              onToggle={filters.toggleTag}
              onMatchChange={filters.setTagMatch}
              onClear={filters.clearTags}
            />
            <FilterMenu<ContactEmailFilter>
              label={t("filter.email")}
              value={filters.email}
              allValue="any"
              options={emailOptions}
              onChange={filters.setEmail}
              dataCy="contacts-email-filter"
            />
            <CreatedFilterMenu
              from={filters.days.from}
              to={filters.days.to}
              onChange={filters.setDays}
              onClear={filters.clearDays}
            />
          </>
        }
        // Fills what the header leaves of the page; the table scrolls inside.
        flexGrow={1}
        flexBasis="0px"
        minH="360px"
      >
        {selectedIds.size > 0 ? (
          <BulkActionsBar
            count={selectedIds.size}
            tags={tags}
            isBusy={bulk.isPending}
            onAddTag={(tagId) => runBulk({ action: "addTag", tagId })}
            onRemoveTag={(tagId) => runBulk({ action: "removeTag", tagId })}
            onDelete={() =>
              setPendingDelete({ kind: "selected", count: selectedIds.size })
            }
            onClear={clearSelection}
          />
        ) : null}
        {renderBody()}
      </Panel>

      <ContactDrawer
        key={opened.opening}
        isOpen={contactDrawer.open}
        onClose={contactDrawer.onClose}
        contact={opened.contact}
        tags={tags}
        areTagsLoaded={tagsQuery.isSuccess}
        onManageTags={tagsDrawer.onOpen}
      />
      <TagsDrawer
        isOpen={tagsDrawer.open}
        onClose={tagsDrawer.onClose}
        tags={tags}
        isLoading={tagsQuery.isLoading}
      />
      <ConfirmDialog
        isOpen={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        isLoading={deleteContact.isPending}
        title={
          pendingDelete?.kind === "selected"
            ? t("bulk.deleteTitle", { count: pendingDelete.count })
            : t("delete.title", {
                name: pendingDelete?.kind === "one" ? pendingDelete.contact.name : "",
              })
        }
        description={
          pendingDelete?.kind === "selected"
            ? t("bulk.deleteDescription")
            : t("delete.description")
        }
        confirmLabel={t("actions.delete")}
      />
    </>
  );
}

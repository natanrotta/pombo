import { useMemo, useState } from "react";
import { Box, Button, Icon, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { TagWithCount } from "@/modules/contacts/domain/entities/Contact";
import { NewTagForm } from "@/modules/contacts/presentation/components/NewTagForm";
import { TagRow } from "@/modules/contacts/presentation/components/TagRow";
import { filterTags } from "@/modules/contacts/presentation/utils/contactTags";
import { FiPlus, FiTag } from "@/shared/components/icons";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { AppDrawer } from "@/shared/components/ui/AppDrawer";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { FilterBar } from "@/shared/components/ui/FilterBar";

interface TagsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  tags: TagWithCount[];
  isLoading: boolean;
}

/** The tags of the account: found by name, made with a color, renamed,
 *  recolored and deleted in place. */
export function TagsDrawer({ isOpen, onClose, tags, isLoading }: TagsDrawerProps) {
  const { t } = useTranslation("contacts");
  const [search, setSearch] = useState("");
  const [isCreating, setCreating] = useState(false);
  const shown = useMemo(() => filterTags(tags, search), [tags, search]);

  const renderList = () => {
    if (isLoading) return <SectionCardSkeleton lines={4} />;
    if (tags.length === 0 && !isCreating) {
      return (
        <EmptyState
          icon={FiTag}
          title={t("tags.empty.title")}
          description={t("tags.empty.description")}
          actionLabel={t("tags.new")}
          onAction={() => setCreating(true)}
          size="sm"
        />
      );
    }
    if (shown.length === 0 && tags.length > 0) {
      return (
        <EmptyState
          icon={FiTag}
          title={t("tags.noResults")}
          description={t("tags.noResultsDescription")}
          size="sm"
        />
      );
    }
    return (
      <Stack gap="0" role="list" aria-label={t("tags.title")}>
        {shown.map((tag) => (
          <Box
            key={tag.id}
            role="listitem"
            borderBottomWidth="1px"
            borderColor="border.subtle"
            _last={{ borderBottomWidth: 0 }}
          >
            <TagRow tag={tag} />
          </Box>
        ))}
      </Stack>
    );
  };

  return (
    <AppDrawer
      isOpen={isOpen}
      onClose={onClose}
      title={t("tags.title")}
      footer={
        isCreating ? undefined : (
          <Button size="sm" w="full" onClick={() => setCreating(true)}>
            <Icon boxSize={3.5} aria-hidden>
              <FiPlus />
            </Icon>
            {t("tags.new")}
          </Button>
        )
      }
    >
      <Stack gap="3">
        <FilterBar
          size="sm"
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={t("tags.searchPlaceholder")}
          searchLabel={t("tags.searchLabel")}
        />
        {isCreating ? <NewTagForm onDone={() => setCreating(false)} /> : null}
        {renderList()}
      </Stack>
    </AppDrawer>
  );
}

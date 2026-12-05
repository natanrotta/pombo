import { memo } from "react";
import { Button, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuTrigger,
} from "@/components/ui/menu";
import type { TagWithCount } from "@/modules/contacts/domain/entities/Contact";
import { TagDot } from "@/modules/contacts/presentation/components/TagDot";
import { FiChevronDown, FiTrash2, FiX } from "@/shared/components/icons";

interface BulkActionsBarProps {
  count: number;
  tags: TagWithCount[];
  isBusy: boolean;
  onAddTag: (tagId: string) => void;
  onRemoveTag: (tagId: string) => void;
  onDelete: () => void;
  onClear: () => void;
}

/** What can be done to the selected contacts at once: put a tag on them,
 *  take one off, or delete them. */
export const BulkActionsBar = memo(function BulkActionsBar({
  count,
  tags,
  isBusy,
  onAddTag,
  onRemoveTag,
  onDelete,
  onClear,
}: BulkActionsBarProps) {
  const { t } = useTranslation("contacts");
  return (
    <Flex
      role="region"
      aria-label={t("bulk.label")}
      data-cy="contacts-bulk-bar"
      align="center"
      gap="2"
      wrap="wrap"
      px="4"
      py="2"
      bg="bg.sunken"
      borderBottomWidth="1px"
      borderColor="border.subtle"
      flexShrink={0}
    >
      <Text
        fontSize="sm"
        fontWeight="500"
        me="auto"
        aria-live="polite"
        textStyle="numeric"
      >
        {t("bulk.selected", { count })}
      </Text>
      <TagActionMenu
        label={t("bulk.addTag")}
        tags={tags}
        disabled={isBusy}
        onPick={onAddTag}
        dataCy="contacts-bulk-add-tag"
      />
      <TagActionMenu
        label={t("bulk.removeTag")}
        tags={tags}
        disabled={isBusy}
        onPick={onRemoveTag}
        dataCy="contacts-bulk-remove-tag"
      />
      <Button
        size="xs"
        variant={"dangerOutline" as "outline"}
        onClick={onDelete}
        disabled={isBusy}
      >
        <Icon boxSize={3.5} aria-hidden>
          <FiTrash2 />
        </Icon>
        {t("bulk.delete")}
      </Button>
      <Button size="xs" variant="ghost" onClick={onClear}>
        <Icon boxSize={3.5} aria-hidden>
          <FiX />
        </Icon>
        {t("bulk.clear")}
      </Button>
    </Flex>
  );
});

interface TagActionMenuProps {
  label: string;
  tags: TagWithCount[];
  disabled: boolean;
  onPick: (tagId: string) => void;
  dataCy: string;
}

function TagActionMenu({
  label,
  tags,
  disabled,
  onPick,
  dataCy,
}: TagActionMenuProps) {
  const { t } = useTranslation("contacts");
  return (
    <MenuRoot positioning={{ placement: "bottom-end" }}>
      <MenuTrigger asChild>
        <Button size="xs" variant="outline" disabled={disabled} data-cy={dataCy}>
          {label}
          <Icon boxSize={3} color="text.muted" aria-hidden>
            <FiChevronDown />
          </Icon>
        </Button>
      </MenuTrigger>
      <MenuContent maxH="min(360px, var(--available-height))" overflowY="auto">
        {tags.length === 0 ? (
          <MenuItem value="none" disabled>
            {t("filter.noTags")}
          </MenuItem>
        ) : (
          tags.map((tag) => (
            <MenuItem key={tag.id} value={tag.id} onClick={() => onPick(tag.id)}>
              <TagDot color={tag.color} />
              <chakra.span truncate>{tag.label}</chakra.span>
            </MenuItem>
          ))
        )}
      </MenuContent>
    </MenuRoot>
  );
}

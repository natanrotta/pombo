import { memo } from "react";
import { Button, chakra, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { TAG_MATCHES } from "@pingo/shared-types";
import {
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuItemGroup,
  MenuRadioItem,
  MenuRadioItemGroup,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import type {
  TagMatch,
  TagWithCount,
} from "@/modules/contacts/domain/entities/Contact";
import { TagDot } from "@/modules/contacts/presentation/components/TagDot";
import { FiChevronDown } from "@/shared/components/icons";

interface TagsFilterMenuProps {
  tags: TagWithCount[];
  tagIds: readonly string[];
  tagMatch: TagMatch;
  onToggle: (tagId: string) => void;
  onMatchChange: (value: TagMatch) => void;
  onClear: () => void;
}

/** The filter by tags: any number of them, each with its count, and whether
 *  a contact needs any of them or all. */
export const TagsFilterMenu = memo(function TagsFilterMenu({
  tags,
  tagIds,
  tagMatch,
  onToggle,
  onMatchChange,
  onClear,
}: TagsFilterMenuProps) {
  const { t } = useTranslation("contacts");
  const isActive = tagIds.length > 0;
  const label = isActive
    ? t("filter.tagsActive", { count: tagIds.length })
    : t("filter.tags");

  return (
    <MenuRoot positioning={{ placement: "bottom-end" }} closeOnSelect={false}>
      <MenuTrigger asChild>
        <Button
          variant="outline"
          data-cy="contacts-tags-filter"
          data-active={isActive || undefined}
          borderColor={isActive ? "border.brand" : undefined}
          bg={isActive ? "bg.muted" : undefined}
        >
          {label}
          <Icon boxSize={3.5} color="text.muted" aria-hidden>
            <FiChevronDown />
          </Icon>
        </Button>
      </MenuTrigger>
      <MenuContent
        w="260px"
        maxH="min(480px, var(--available-height))"
        overflowY="auto"
      >
        <MenuItemGroup title={t("filter.match")}>
          <MenuRadioItemGroup
            value={tagMatch}
            onValueChange={({ value }) => onMatchChange(value as TagMatch)}
          >
            {TAG_MATCHES.map((match) => (
              <MenuRadioItem key={match} value={match}>
                {t(`filter.matchOption.${match}`)}
              </MenuRadioItem>
            ))}
          </MenuRadioItemGroup>
        </MenuItemGroup>
        <MenuSeparator />
        <MenuItemGroup title={t("filter.tags")}>
          {tags.length === 0 ? (
            <Text px="2" py="1.5" fontSize="sm" color="text.muted">
              {t("filter.noTags")}
            </Text>
          ) : (
            tags.map((tag) => (
              <MenuCheckboxItem
                key={tag.id}
                value={tag.id}
                checked={tagIds.includes(tag.id)}
                onCheckedChange={() => onToggle(tag.id)}
              >
                <TagDot color={tag.color} />
                <chakra.span truncate flex="1">
                  {tag.label}
                </chakra.span>
                <chakra.span
                  textStyle="numeric"
                  fontSize="xs"
                  color="text.muted"
                >
                  {tag.contactCount}
                </chakra.span>
              </MenuCheckboxItem>
            ))
          )}
        </MenuItemGroup>
        <MenuSeparator />
        <MenuItem
          value="clear"
          onClick={onClear}
          disabled={!isActive}
          justifyContent="center"
          color="text.secondary"
        >
          {t("filter.clear")}
        </MenuItem>
      </MenuContent>
    </MenuRoot>
  );
});

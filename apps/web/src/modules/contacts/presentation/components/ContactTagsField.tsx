import { memo, useMemo } from "react";
import { Button, chakra, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuTrigger,
} from "@/components/ui/menu";
import type { TagWithCount } from "@/modules/contacts/domain/entities/Contact";
import { TagDot } from "@/modules/contacts/presentation/components/TagDot";
import { FiPlus, FiSettings } from "@/shared/components/icons";
import { Tag } from "@/shared/components/ui/Tag";

interface ContactTagsFieldProps {
  tags: TagWithCount[];
  value: string[];
  onChange: (tagIds: string[]) => void;
  /** Opens the tags drawer, to make, rename or delete one. */
  onManage: () => void;
}

/** The tags of a contact as chips: an × takes one off, "Adicionar" puts one
 *  of the others on. */
export const ContactTagsField = memo(function ContactTagsField({
  tags,
  value,
  onChange,
  onManage,
}: ContactTagsFieldProps) {
  const { t } = useTranslation("contacts");
  const chosen = useMemo(
    () =>
      value.flatMap((id) => tags.filter((tag) => tag.id === id)),
    [tags, value],
  );
  const others = useMemo(
    () => tags.filter((tag) => !value.includes(tag.id)),
    [tags, value],
  );

  return (
    <Stack gap="2" role="group" aria-label={t("form.tags")}>
      <Flex justify="space-between" align="center">
        <Text textStyle="label" fontSize="sm">
          {t("form.tags")}
        </Text>
        <Button size="2xs" variant="ghost" onClick={onManage}>
          <Icon boxSize={3} aria-hidden>
            <FiSettings />
          </Icon>
          {t("form.manageTags")}
        </Button>
      </Flex>
      <Flex gap="1.5" wrap="wrap" align="center">
        {chosen.map((tag) => (
          <Tag
            key={tag.id}
            icon={<TagDot color={tag.color} />}
            onRemove={() => onChange(value.filter((id) => id !== tag.id))}
            removeLabel={t("form.removeTag", { label: tag.label })}
          >
            {tag.label}
          </Tag>
        ))}
        <MenuRoot positioning={{ placement: "bottom-start" }}>
          <MenuTrigger asChild>
            <Button
              size="2xs"
              variant="outline"
              disabled={others.length === 0}
              data-cy="contact-add-tag"
            >
              <Icon boxSize={3} aria-hidden>
                <FiPlus />
              </Icon>
              {t("form.addTag")}
            </Button>
          </MenuTrigger>
          {/* Inside the drawer, which hides what is outside it. */}
          <MenuContent
            portalled={false}
            maxH="min(320px, var(--available-height))"
            overflowY="auto"
          >
            {others.map((tag) => (
              <MenuItem
                key={tag.id}
                value={tag.id}
                onClick={() => onChange([...value, tag.id])}
              >
                <TagDot color={tag.color} />
                <chakra.span truncate>{tag.label}</chakra.span>
              </MenuItem>
            ))}
          </MenuContent>
        </MenuRoot>
      </Flex>
    </Stack>
  );
});

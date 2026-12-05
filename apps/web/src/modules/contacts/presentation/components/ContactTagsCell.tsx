import { memo } from "react";
import { chakra, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { Tag as ContactTag } from "@/modules/contacts/domain/entities/Contact";
import { TagDot } from "@/modules/contacts/presentation/components/TagDot";
import { visibleTags } from "@/modules/contacts/presentation/utils/contactTags";
import { Tag } from "@/shared/components/ui/Tag";

interface ContactTagsCellProps {
  tags: ContactTag[];
}

/** The tags of a row: the first two and "+N", which names the others. */
export const ContactTagsCell = memo(function ContactTagsCell({
  tags,
}: ContactTagsCellProps) {
  const { t } = useTranslation("contacts");
  const { shown, hidden } = visibleTags(tags);
  const others = tags.slice(shown.length).map(({ label }) => label);
  return (
    <Flex gap="1" minW={0} overflow="hidden">
      {shown.map((tag) => (
        <Tag key={tag.id} icon={<TagDot color={tag.color} />}>
          {tag.label}
        </Tag>
      ))}
      {hidden > 0 ? (
        <chakra.span display="inline-flex" title={others.join(", ")}>
          <Tag>
            <span aria-hidden>{`+${hidden}`}</span>
            <chakra.span srOnly>
              {t("table.moreTags", { labels: others.join(", ") })}
            </chakra.span>
          </Tag>
        </chakra.span>
      ) : null}
    </Flex>
  );
});

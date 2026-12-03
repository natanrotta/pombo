import { chakra, Icon } from "@chakra-ui/react";
import type { StoredContactCard, StoredContent } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import { FiUser } from "@/shared/components/icons";
import { formatPhoneDisplay } from "@/shared/utils/phone";
import { phonesOfVcard } from "./bubbleKind";

interface BubbleContactsProps {
  content: Pick<StoredContent, "contacts" | "contact">;
}

/** Every card of the message, old data (one `contact`) included. */
function cardsOf(content: BubbleContactsProps["content"]): StoredContactCard[] {
  if (content.contacts?.length) return content.contacts;
  if (content.contact)
    return [{ name: content.contact.name, vcard: content.contact.vcard }];
  return [];
}

/**
 * One or more shared contact cards: a round placeholder, the name and the
 * first number of each. More than one says how many came.
 */
export function BubbleContacts({ content }: BubbleContactsProps) {
  const { t } = useTranslation("common");
  const cards = cardsOf(content);

  return (
    <chakra.span
      data-cy="bubble-contacts"
      display="flex"
      flexDirection="column"
      gap="1"
      mb="1"
      minW="220px"
    >
      {cards.length > 1 ? (
        <chakra.span fontSize="xs" color="chat.meta">
          {t("chat.contacts", { count: cards.length })}
        </chakra.span>
      ) : null}
      {cards.map((card, index) => {
        const phone = card.phones?.[0] ?? phonesOfVcard(card.vcard)[0];
        return (
          <chakra.span
            key={`${card.name ?? ""}-${index}`}
            display="flex"
            alignItems="center"
            gap="2.5"
            px="2.5"
            py="2"
            borderRadius="9px"
            bg="chat.wash"
          >
            <chakra.span
              aria-hidden
              flexShrink={0}
              boxSize="8"
              borderRadius="full"
              display="grid"
              placeItems="center"
              bg="chat.media"
              color="chat.meta"
            >
              <Icon boxSize="3.5">
                <FiUser />
              </Icon>
            </chakra.span>
            <chakra.span
              display="flex"
              flexDirection="column"
              lineHeight="1.35"
              minW={0}
            >
              <chakra.span fontSize="sm" fontWeight="500" truncate>
                {card.name || t("chat.unnamedContact")}
              </chakra.span>
              {phone ? (
                <chakra.span
                  fontSize="xs"
                  color="chat.meta"
                  fontVariantNumeric="tabular-nums"
                >
                  {formatPhoneDisplay(phone)}
                </chakra.span>
              ) : null}
            </chakra.span>
          </chakra.span>
        );
      })}
    </chakra.span>
  );
}

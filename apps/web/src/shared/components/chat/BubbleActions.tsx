import { chakra, Icon } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiCornerUpLeft,
  FiExternalLink,
  FiList,
} from "@/shared/components/icons";
import { safeHref } from "./bubbleKind";

export interface BubbleAction {
  title: string;
  /** A link button (`cta_url`, a template's URL button). */
  url?: string;
}

interface BubbleActionsProps {
  actions: BubbleAction[];
  /** The label of the button that opens a list (`interactive.list.button`). */
  listLabel?: string;
}

/**
 * The buttons offered under a bubble (`.wbtn`): one white key per button, in
 * the read-tick blue, like the phone draws them. They show what was offered;
 * only a link button does something here (it opens its page in a new tab, and
 * only when it is http or https). A list shows the one button that opens it.
 */
export function BubbleActions({ actions, listLabel }: BubbleActionsProps) {
  const { t } = useTranslation("common");
  const keys: (BubbleAction & { icon: typeof FiList })[] = listLabel
    ? [{ title: listLabel, icon: FiList }]
    : actions.map((action) => ({
        ...action,
        icon: action.url ? FiExternalLink : FiCornerUpLeft,
      }));

  if (keys.length === 0) return null;

  return (
    <chakra.span
      data-cy="bubble-actions"
      display="flex"
      flexDirection="column"
      gap="1"
      mt="1"
      w="full"
    >
      {keys.map((key, index) => {
        const href = safeHref(key.url);
        const style = {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "1.5",
          minH: "9",
          px: "3",
          borderRadius: "lg",
          bg: "chat.in",
          boxShadow: "0 0 0 1px {colors.chat.in-border}",
          color: "chat.tick",
          fontSize: "sm",
          fontWeight: "500",
          textAlign: "center",
        } as const;
        const content = (
          <>
            <Icon boxSize="3.5" aria-hidden flexShrink={0}>
              <key.icon />
            </Icon>
            <chakra.span truncate>{key.title}</chakra.span>
          </>
        );

        return href ? (
          <chakra.a
            key={`${key.title}-${index}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("chat.openLink", { title: key.title })}
            {...style}
            _hover={{ bg: "bg.hover" }}
            _focusVisible={{
              outline: "2px solid",
              outlineColor: "border.brand",
              outlineOffset: "2px",
            }}
          >
            {content}
          </chakra.a>
        ) : (
          <chakra.span key={`${key.title}-${index}`} {...style}>
            {content}
          </chakra.span>
        );
      })}
    </chakra.span>
  );
}

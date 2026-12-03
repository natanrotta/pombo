import { useId, useState } from "react";
import { chakra, Icon } from "@chakra-ui/react";
import type { StoredInteractive } from "@pingo/shared-types";
import { useTranslation } from "react-i18next";
import {
  FiChevronDown,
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
  /** The menu of a list message (`interactive.list`): its one button shows
   *  the sections and their options. */
  list?: StoredInteractive["list"];
}

const KEY_STYLE = {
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

const FOCUS_RING = {
  outline: "2px solid",
  outlineColor: "border.brand",
  outlineOffset: "2px",
} as const;

/**
 * The buttons offered under a bubble (`.wbtn`): one white key per button, in
 * the read-tick blue, like the phone draws them. They show what was offered;
 * only a link button does something here (it opens its page in a new tab, and
 * only when it is http or https). A list shows the one button that opens it,
 * and that button shows its sections and options, read-only, below it.
 */
export function BubbleActions({ actions, list }: BubbleActionsProps) {
  if (list) return <ListMenu list={list} />;
  if (actions.length === 0) return null;

  return (
    <chakra.span
      data-cy="bubble-actions"
      display="flex"
      flexDirection="column"
      gap="1"
      mt="1"
      w="full"
    >
      {actions.map((action, index) => (
        <ActionKey key={`${action.title}-${index}`} action={action} />
      ))}
    </chakra.span>
  );
}

function ActionKey({ action }: { action: BubbleAction }) {
  const { t } = useTranslation("common");
  const href = safeHref(action.url);
  const KeyIcon = action.url ? FiExternalLink : FiCornerUpLeft;
  const content = (
    <>
      <Icon boxSize="3.5" aria-hidden flexShrink={0}>
        <KeyIcon />
      </Icon>
      <chakra.span truncate>{action.title}</chakra.span>
    </>
  );

  return href ? (
    <chakra.a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("chat.openLink", { title: action.title })}
      {...KEY_STYLE}
      _hover={{ bg: "bg.hover" }}
      _focusVisible={FOCUS_RING}
    >
      {content}
    </chakra.a>
  ) : (
    <chakra.span {...KEY_STYLE}>{content}</chakra.span>
  );
}

function ListMenu({ list }: { list: NonNullable<StoredInteractive["list"]> }) {
  const { t } = useTranslation("common");
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const sections = list.sections.filter((section) => section.rows.length > 0);

  return (
    <chakra.span
      data-cy="bubble-actions"
      display="flex"
      flexDirection="column"
      gap="1"
      mt="1"
      w="full"
    >
      <chakra.button
        type="button"
        data-cy="bubble-list-toggle"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        aria-controls={menuId}
        {...KEY_STYLE}
        cursor="pointer"
        _hover={{ bg: "bg.hover" }}
        _focusVisible={FOCUS_RING}
      >
        <Icon boxSize="3.5" aria-hidden flexShrink={0}>
          <FiList />
        </Icon>
        <chakra.span truncate>{list.button}</chakra.span>
        <Icon
          boxSize="3.5"
          aria-hidden
          flexShrink={0}
          transform={isOpen ? "rotate(180deg)" : undefined}
          transition="transform 150ms ease"
        >
          <FiChevronDown />
        </Icon>
      </chakra.button>
      <chakra.span
        id={menuId}
        data-cy="bubble-list-menu"
        role="group"
        aria-label={list.button}
        hidden={!isOpen}
        display={isOpen ? "flex" : "none"}
        flexDirection="column"
        gap="2"
        px="3"
        py="2.5"
        borderRadius="lg"
        bg="chat.in"
        boxShadow="0 0 0 1px {colors.chat.in-border}"
        color="chat.text"
      >
        {sections.length === 0 ? (
          <chakra.span fontSize="xs" color="chat.meta">
            {t("chat.listEmpty")}
          </chakra.span>
        ) : null}
        {sections.map((section, sectionIndex) => (
          <chakra.span
            key={`${section.title ?? ""}-${sectionIndex}`}
            display="flex"
            flexDirection="column"
            gap="1"
          >
            {section.title ? (
              <chakra.span textStyle="overline" color="chat.meta">
                {section.title}
              </chakra.span>
            ) : null}
            <chakra.ul listStyleType="none" m="0" p="0">
              {section.rows.map((row) => (
                <chakra.li
                  key={row.id}
                  display="flex"
                  flexDirection="column"
                  py="1"
                  borderTopWidth="1px"
                  borderColor="chat.in-border"
                  _first={{ borderTopWidth: 0 }}
                >
                  <chakra.span fontSize="sm">{row.title}</chakra.span>
                  {row.description ? (
                    <chakra.span fontSize="xs" color="chat.meta">
                      {row.description}
                    </chakra.span>
                  ) : null}
                </chakra.li>
              ))}
            </chakra.ul>
          </chakra.span>
        ))}
      </chakra.span>
    </chakra.span>
  );
}

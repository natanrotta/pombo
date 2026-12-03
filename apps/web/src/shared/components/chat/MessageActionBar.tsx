import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { chakra, Icon, IconButton } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import {
  PopoverBody,
  PopoverContent,
  PopoverRoot,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  FiCopy,
  FiCornerUpLeft,
  FiMoreHorizontal,
  FiSmile,
  FiTrash2,
} from "@/shared/components/icons";
import { ReactionPicker } from "./ReactionPicker";

/** An action of the message's own kind, first in the menu ("Responder em
 *  público" on an Instagram comment). */
export interface MessageMenuItem {
  value: string;
  label: string;
  icon: ComponentType;
  onSelect: () => void;
  disabled?: boolean;
}

export interface MessageActionBarProps {
  /** The reactions offered; none: no reaction button. */
  reactions: readonly string[];
  /** Ours now; `null` for none. */
  myReaction: string | null;
  /** The emoji picked (the caller takes ours back when it is the same). */
  onReact?: (emoji: string) => void;
  onReply?: () => void;
  /** Present only when the message has a text to copy. */
  onCopy?: () => void;
  /** Who it can be deleted for, one menu item each: "Apagar para todos",
   *  "Apagar para mim". */
  deleteScopes?: readonly ("everyone" | "me")[];
  /** Asks to delete it for them; the button the focus goes back to once the
   *  question is answered. */
  onDelete?: (
    scope: "everyone" | "me",
    returnFocusTo: HTMLElement | null,
  ) => void;
  /** Our message: the bar sits at its left and the layers open to the
   *  right edge. */
  fromMe: boolean;
  /** Actions of this kind of message, at the top of the menu. */
  menuItems?: readonly MessageMenuItem[];
}

const BAR_BUTTON = {
  variant: "quiet" as "ghost",
  size: "xs" as const,
  color: "text.muted",
  _hover: { bg: "bg.hover", color: "text.primary" },
};

/**
 * The actions of a message (`.mact`), beside its bubble: react, reply, and a
 * menu with the message's own actions (`menuItems`), reply, react, copy and
 * delete. It shows on hover and while the
 * focus is in it, always on a touch screen, and stays while one of its layers
 * is open. One stop of Tab (a toolbar): the arrows, Home and End move between
 * its buttons; Esc closes a layer and gives the focus back to its button.
 * Only the actions passed are offered.
 */
export function MessageActionBar({
  reactions,
  myReaction,
  onReact,
  onReply,
  onCopy,
  deleteScopes = [],
  onDelete,
  fromMe,
  menuItems = [],
}: MessageActionBarProps) {
  const { t } = useTranslation("common");
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [active, setActive] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const reactButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const pickerTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(pickerTimer.current), []);

  const canReact = reactions.length > 0 && onReact !== undefined;
  const canDelete = deleteScopes.length > 0 && onDelete !== undefined;
  // The stop of Tab stays on a button that is still there when fewer are
  // offered (the window closed).
  const count = Number(canReact) + Number(onReply !== undefined) + 1;
  const current = Math.min(active, count - 1);
  const buttons: { key: string; node: (index: number) => ReactNode }[] = [];
  const stop = (index: number) => ({
    "data-bar-button": "",
    tabIndex: index === current ? 0 : -1,
    onFocus: () => setActive(index),
  });

  if (canReact) {
    buttons.push({
      key: "react",
      node: (index) => (
        <PopoverRoot
          open={isPickerOpen}
          onOpenChange={({ open }) => setIsPickerOpen(open)}
          positioning={{ placement: fromMe ? "top-end" : "top-start" }}
          // The focus lands on ours, or on the first: the picker's own stop.
          initialFocusEl={() =>
            picker.current?.querySelector<HTMLElement>('[tabindex="0"]') ?? null
          }
          finalFocusEl={() => reactButton.current}
          lazyMount
          unmountOnExit
        >
          <PopoverTrigger asChild>
            <IconButton
              ref={reactButton}
              aria-label={t("chat.actions.react")}
              data-cy="message-react"
              {...BAR_BUTTON}
              {...stop(index)}
            >
              <Icon boxSize="15px">
                <FiSmile />
              </Icon>
            </IconButton>
          </PopoverTrigger>
          <PopoverContent w="auto" borderRadius="full">
            <PopoverBody ref={picker} p="1">
              <ReactionPicker
                options={reactions}
                selected={myReaction}
                label={t("chat.actions.reactions")}
                onPick={(emoji) => {
                  setIsPickerOpen(false);
                  onReact?.(emoji);
                }}
              />
            </PopoverBody>
          </PopoverContent>
        </PopoverRoot>
      ),
    });
  }
  if (onReply) {
    buttons.push({
      key: "reply",
      node: (index) => (
        <IconButton
          aria-label={t("chat.actions.reply")}
          data-cy="message-reply"
          onClick={onReply}
          {...BAR_BUTTON}
          {...stop(index)}
        >
          <Icon boxSize="15px">
            <FiCornerUpLeft />
          </Icon>
        </IconButton>
      ),
    });
  }
  buttons.push({
    key: "more",
    node: (index) => (
      <MenuRoot
        open={isMenuOpen}
        onOpenChange={({ open }) => setIsMenuOpen(open)}
        positioning={{ placement: fromMe ? "top-end" : "top-start" }}
      >
        <MenuTrigger asChild>
          <IconButton
            ref={moreButton}
            aria-label={t("chat.actions.more")}
            data-cy="message-more"
            {...BAR_BUTTON}
            {...stop(index)}
          >
            <Icon boxSize="15px">
              <FiMoreHorizontal />
            </Icon>
          </IconButton>
        </MenuTrigger>
        <MenuContent minW="200px">
          {menuItems.map(
            ({ value, label, icon: Glyph, onSelect, disabled }) => (
              <MenuItem
                key={value}
                value={value}
                data-cy={`message-menu-${value}`}
                disabled={disabled}
                onClick={onSelect}
              >
                <Icon boxSize="15px">
                  <Glyph />
                </Icon>
                {label}
              </MenuItem>
            ),
          )}
          {menuItems.length > 0 &&
          (onReply || canReact || onCopy || canDelete) ? (
            <MenuSeparator />
          ) : null}
          {onReply ? (
            <MenuItem value="reply" onClick={onReply}>
              <Icon boxSize="15px">
                <FiCornerUpLeft />
              </Icon>
              {t("chat.actions.reply")}
            </MenuItem>
          ) : null}
          {canReact ? (
            <MenuItem
              value="react"
              // The picker opens at its own button once the menu is gone.
              onClick={() => {
                pickerTimer.current = setTimeout(
                  () => setIsPickerOpen(true),
                  0,
                );
              }}
            >
              <Icon boxSize="15px">
                <FiSmile />
              </Icon>
              {t("chat.actions.react")}
            </MenuItem>
          ) : null}
          {onCopy ? (
            <MenuItem value="copy" onClick={onCopy}>
              <Icon boxSize="15px">
                <FiCopy />
              </Icon>
              {t("chat.actions.copy")}
            </MenuItem>
          ) : null}
          {canDelete && (onReply || canReact || onCopy) ? (
            <MenuSeparator />
          ) : null}
          {canDelete
            ? deleteScopes.map((scope) => (
                <MenuItem
                  key={scope}
                  value={`delete-${scope}`}
                  data-cy={`message-delete-${scope}`}
                  onClick={() => onDelete?.(scope, moreButton.current)}
                  color="status.error.fg"
                  _highlighted={{
                    bg: "status.error.bg",
                    color: "status.error.fg",
                  }}
                >
                  <Icon boxSize="15px" color="status.error.fg">
                    <FiTrash2 />
                  </Icon>
                  {t(
                    scope === "everyone"
                      ? "chat.actions.deleteForEveryone"
                      : "chat.actions.deleteForMe",
                  )}
                </MenuItem>
              ))
            : null}
        </MenuContent>
      </MenuRoot>
    ),
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof Node && !bar.current?.contains(event.target)) {
      return;
    }
    const last = buttons.length - 1;
    const step: Record<string, number> = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current === 0 ? last : current - 1,
      Home: 0,
      End: last,
    };
    if (!(event.key in step)) return;
    event.preventDefault();
    const next = step[event.key];
    setActive(next);
    const targets =
      bar.current?.querySelectorAll<HTMLButtonElement>("[data-bar-button]");
    targets?.item(next)?.focus();
  };

  const isOpen = isPickerOpen || isMenuOpen;

  return (
    <chakra.div
      ref={bar}
      role="toolbar"
      aria-label={t("chat.actions.label")}
      aria-orientation="horizontal"
      data-cy="message-actions"
      data-open={isOpen || undefined}
      display="flex"
      flexShrink={0}
      alignSelf="center"
      gap="1px"
      p="0.5"
      borderRadius="lg"
      bg="bg.elevated"
      boxShadow="sm"
      opacity={isOpen ? 1 : 0}
      transition="opacity 140ms ease"
      _groupHover={{ opacity: 1 }}
      _focusWithin={{ opacity: 1 }}
      css={{ "@media (hover: none)": { opacity: 1 } }}
      onKeyDown={handleKeyDown}
    >
      {buttons.map(({ key, node }, index) => (
        <Fragment key={key}>{node(index)}</Fragment>
      ))}
    </chakra.div>
  );
}

import { memo } from "react";
import { Icon, IconButton } from "@chakra-ui/react";
import {
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { FiMoreVertical } from "@/shared/components/icons";
import type { IconType } from "@/shared/components/icons";
import type { RowMenuPlacement } from "@/shared/utils/menuPlacement";
import { useTranslation } from "react-i18next";

export interface ActionMenuItem {
  label: string;
  icon?: IconType;
  onClick: () => void;
  isDisabled?: boolean;
  isDanger?: boolean;
}

interface ActionMenuProps {
  items: ActionMenuItem[];
  /** The accessible name of the button ("Ações de Vendas"). */
  triggerLabel?: string;
  /** Fixed side to open on, with no flipping: a row decides it by its place
   *  in the list (`rowMenuPlacement`), so it never depends on a measurement. */
  placement?: RowMenuPlacement;
}

function ActionMenuComponent({
  items,
  triggerLabel,
  placement,
}: ActionMenuProps) {
  const { t } = useTranslation("common");
  const normalItems = items.filter((item) => !item.isDanger);
  const dangerItems = items.filter((item) => item.isDanger);

  return (
    <MenuRoot positioning={placement ? { placement, flip: false } : undefined}>
      {/* v3 drives the trigger with `asChild` instead of v2's `as={IconButton}`,
          and every item needs a stable `value` (it is the selection key). */}
      <MenuTrigger asChild>
        <IconButton
          aria-label={triggerLabel ?? t("actions.actions")}
          // The recipe's `quiet` icon tool (`.ib`), outside Chakra's typegen.
          variant={"quiet" as "ghost"}
          size="sm"
        >
          <FiMoreVertical />
        </IconButton>
      </MenuTrigger>
      <MenuContent>
        {normalItems.map((item) => (
          <MenuItem
            key={item.label}
            value={item.label}
            onClick={item.onClick}
            disabled={item.isDisabled}
          >
            {item.icon ? (
              <Icon boxSize="15px">
                <item.icon />
              </Icon>
            ) : null}
            {item.label}
          </MenuItem>
        ))}
        {dangerItems.length > 0 && normalItems.length > 0 && <MenuSeparator />}
        {dangerItems.map((item) => (
          <MenuItem
            key={item.label}
            value={item.label}
            onClick={item.onClick}
            disabled={item.isDisabled}
            color="status.error.fg"
            _highlighted={{ bg: "status.error.bg", color: "status.error.fg" }}
          >
            {item.icon ? (
              <Icon boxSize="15px" color="status.error.fg">
                <item.icon />
              </Icon>
            ) : null}
            {item.label}
          </MenuItem>
        ))}
      </MenuContent>
    </MenuRoot>
  );
}

export const ActionMenu = memo(ActionMenuComponent);

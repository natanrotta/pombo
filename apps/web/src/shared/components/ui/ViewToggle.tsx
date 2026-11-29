import { memo } from "react";
import { chakra, Flex } from "@chakra-ui/react";
import { FiGrid, FiList } from "@/shared/components/icons";
import { segmentedItem, segmentedTrack } from "@/shared/components/ui/segmented";

export type ListView = "grid" | "list";

interface ViewToggleProps {
  value: ListView;
  onChange: (value: ListView) => void;
  gridLabel: string;
  listLabel: string;
}

/**
 * Two segmented buttons that switch a list between cards and rows.
 *
 * A `chakra.button` rather than `IconButton`: the button recipe's icon rule
 * shrinks a bare lucide glyph to its fallback size inside an icon-only button.
 */
function ViewToggleComponent({
  value,
  onChange,
  gridLabel,
  listLabel,
}: ViewToggleProps) {
  const options: { view: ListView; label: string; icon: typeof FiGrid }[] = [
    { view: "grid", label: gridLabel, icon: FiGrid },
    { view: "list", label: listLabel, icon: FiList },
  ];

  return (
    <Flex
      {...segmentedTrack}
    >
      {options.map(({ view, label, icon: OptionIcon }) => {
        const isActive = value === view;
        return (
          <chakra.button
            key={view}
            type="button"
            aria-label={label}
            aria-pressed={isActive}
            data-cy={`view-${view}`}
            onClick={() => onChange(view)}
            display="grid"
            placeItems="center"
            w="34px"
            {...segmentedItem(isActive)}
          >
            {/* Inline size: a bare lucide glyph otherwise falls back to its
                1em box, which reads as a dot at this button size. */}
            <OptionIcon width={15} height={15} style={{ width: 15, height: 15 }} />
          </chakra.button>
        );
      })}
    </Flex>
  );
}

export const ViewToggle = memo(ViewToggleComponent);

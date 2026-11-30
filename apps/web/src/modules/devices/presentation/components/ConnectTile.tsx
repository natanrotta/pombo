import { chakra, Icon, Text } from "@chakra-ui/react";
import { FiPlus } from "@/shared/components/icons";

interface ConnectTileProps {
  label: string;
  hint: string;
  onClick: () => void;
}

/** The dashed "connect a number" tile that closes the card grid. */
export function ConnectTile({ label, hint, onClick }: ConnectTileProps) {
  return (
    <chakra.button
      type="button"
      data-cy="devices-connect-tile"
      onClick={onClick}
      display="flex"
      flexDirection="column"
      alignItems="center"
      justifyContent="center"
      gap={2.5}
      minH="150px"
      p={5}
      bg="transparent"
      borderWidth="1px"
      borderStyle="dashed"
      borderColor="border.strong"
      borderRadius="2xl"
      color="text.secondary"
      cursor="pointer"
      transition="background-color 150ms ease, border-color 150ms ease"
      _hover={{ bg: "bg.muted", color: "text.primary" }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: "border.focus",
        outlineOffset: "2px",
      }}
    >
      <Icon boxSize={5}>
        <FiPlus />
      </Icon>
      <Text textStyle="numeric" fontWeight="500" fontSize="sm">
        {label}
      </Text>
      <Text textStyle="numeric" fontSize="xs" color="text.muted">
        {hint}
      </Text>
    </chakra.button>
  );
}

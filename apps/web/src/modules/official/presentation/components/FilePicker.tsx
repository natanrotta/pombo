import { useRef, type ChangeEvent, type ReactNode } from "react";
import { chakra } from "@chakra-ui/react";
import type { OfficialMediaType } from "@/modules/official/domain/entities/OfficialMessage";
import { acceptOf } from "@/modules/official/presentation/utils/officialFile";

interface FilePickerProps {
  ariaLabel: string;
  allowed: readonly OfficialMediaType[];
  /** Another channel's own list of types, instead of `allowed`'s. */
  accept?: string;
  onChoose: (file: File) => void;
  /** Renders the button that opens the picker. */
  children: (open: () => void) => ReactNode;
}

/** The browser's file picker, behind a button of the design system. */
export function FilePicker({
  ariaLabel,
  allowed,
  accept,
  onChoose,
  children,
}: FilePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // So that the same file can be chosen again.
    event.target.value = "";
    if (file) onChoose(file);
  };

  return (
    <>
      <chakra.input
        ref={inputRef}
        type="file"
        hidden
        aria-label={ariaLabel}
        accept={accept ?? acceptOf(allowed)}
        onChange={handleChange}
      />
      {children(() => inputRef.current?.click())}
    </>
  );
}

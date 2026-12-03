import { useCallback, useState } from "react";
import {
  readTextSize,
  saveTextSize,
  type TextSize,
} from "@/shared/utils/textSize";

/** The text size of this browser, and the switch that applies and keeps it. */
export function useTextSize() {
  const [textSize, setTextSize] = useState<TextSize>(readTextSize);

  const changeTextSize = useCallback((size: TextSize) => {
    saveTextSize(size);
    setTextSize(size);
  }, []);

  return { textSize, changeTextSize };
}

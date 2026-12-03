/** "pt_BR" as the person reads it ("português (Brasil)"); the code itself when
 *  the browser does not know it. */
export function languageName(code: string, locale: string): string {
  try {
    return (
      new Intl.DisplayNames([locale], { type: "language" }).of(
        code.replace("_", "-"),
      ) ?? code
    );
  } catch {
    return code;
  }
}

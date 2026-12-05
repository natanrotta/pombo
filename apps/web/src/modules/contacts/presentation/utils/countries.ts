import {
  getCountries,
  getCountryCallingCode,
} from "libphonenumber-js/min";

export interface CountryOption {
  /** ISO 3166 region (`BR`). */
  value: string;
  /** "Brasil (+55)". */
  label: string;
}

/** Every country a phone can be read in, by its name in the user's language;
 *  the one chosen by default comes first. */
export function countryOptions(
  language: string,
  first: string,
): CountryOption[] {
  const names = new Intl.DisplayNames([language], { type: "region" });
  const options = getCountries().map((country) => ({
    value: country,
    label: `${names.of(country) ?? country} (+${getCountryCallingCode(country)})`,
  }));
  const collator = new Intl.Collator(language);
  options.sort((a, b) =>
    a.value === first
      ? -1
      : b.value === first
        ? 1
        : collator.compare(a.label, b.label),
  );
  return options;
}

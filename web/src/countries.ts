const names = new Intl.DisplayNames(["de"], { type: "region" });

/** Deutscher Ländername zum ISO-Code; „DE“ → „Deutschland“ */
export const countryName = (code: string): string => {
  try {
    return names.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
};

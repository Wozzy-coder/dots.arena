/** Texts of one area, both languages side by side. The compiler refuses a key that is missing in either of them. */
export const part = <T extends Record<string, string>>(en: T, ja: Record<keyof T, string>) => ({ en, ja: ja as Record<string, string> });

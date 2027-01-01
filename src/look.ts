// How HAL looks on this device. It is kept in a cookie, so a phone and a computer can differ.
export const LOOKS = [
  { id: "auto", name: "Automatic", meaning: "Follows your device" },
  { id: "light", name: "Light", meaning: "For daytime" },
  { id: "dark", name: "Dark", meaning: "For evenings" },
  { id: "reading", name: "Reading", meaning: "Warm page, bigger type" },
] as const;
export type Look = (typeof LOOKS)[number]["id"];

export const isLook = (text: string): text is Look => LOOKS.some((look) => look.id === text);

export function lookFrom(cookies = ""): Look {
  const look = /(?:^|;\s*)look=(\w+)/.exec(cookies)?.[1] ?? "";
  return isLook(look) ? look : "auto";
}

export const lookCookie = (look: Look): string => `look=${look}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`;

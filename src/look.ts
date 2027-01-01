// How HAL looks on this device. It is kept in a cookie, so a phone and a computer can differ.
// "auto" follows the device, until the button is first tapped.
const LOOKS = ["light", "dark", "reading"] as const;
export type Chosen = (typeof LOOKS)[number];
export type Look = Chosen | "auto";

export const isLook = (text: string): text is Chosen => LOOKS.some((look) => look === text);
/** One tap of the button: light, dark, reading, and round again. */
export const nextLook = (look: Chosen): Chosen => LOOKS[(LOOKS.indexOf(look) + 1) % LOOKS.length]!;

export function lookFrom(cookies = ""): Look {
  const look = /(?:^|;\s*)look=(\w+)/.exec(cookies)?.[1] ?? "";
  return isLook(look) ? look : "auto";
}

export const lookCookie = (look: Chosen): string => `look=${look}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`;

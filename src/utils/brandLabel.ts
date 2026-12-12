const BRAND_LABELS: Record<string, string> = {
  github: "GitHub",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
  x: "X",
};

/** Returns a correctly cased social/platform brand label. */
export function brandLabel(name: string): string {
  return (
    BRAND_LABELS[name.toLowerCase()] ??
    name.charAt(0).toUpperCase() + name.slice(1)
  );
}

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export function formatBytes(bytes: number, locale = "fr"): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 o";
  const units = locale === "fr" ? ["o", "Ko", "Mo", "Go"] : ["B", "KB", "MB", "GB"];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, exponent);
  const digits = exponent === 0 ? 0 : value >= 10 ? 0 : 1;
  return `${value.toFixed(digits).replace(".", locale === "fr" ? "," : ".")} ${units[exponent]}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatNumber(value: number, locale = "fr"): string {
  return new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US").format(value);
}

export function extensionLabel(ext: string): string {
  return ext ? ext.toUpperCase() : "?";
}

export function pluralPages(count: number, locale = "fr"): string {
  if (locale === "fr") return `${formatNumber(count, locale)} page${count > 1 ? "s" : ""}`;
  return `${formatNumber(count, locale)} page${count > 1 ? "s" : ""}`;
}

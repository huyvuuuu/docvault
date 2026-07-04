export function normalizeDvtCode(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  if (digits) return `DVT-${digits}`;
  const prefix = value.toUpperCase().replace(/[^DVT-]/g, "").slice(0, 4);
  return "DVT-".startsWith(prefix) ? prefix : "";
}

export function isDvtCode(value: string): boolean {
  return /^DVT-\d{4}$/.test(value);
}

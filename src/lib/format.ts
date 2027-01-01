export function taka(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return "৳" + n.toLocaleString("en-BD", { maximumFractionDigits: 2 });
}

export function dateBn(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("bn-BD", { day: "2-digit", month: "short", year: "numeric" });
}

export function dateTimeBn(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("bn-BD", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const ORDER_STATUS_BN: Record<string, string> = {
  pending: "পেন্ডিং",
  confirmed: "কনফার্মড",
  shipped: "পাঠানো হয়েছে",
  delivered: "ডেলিভারি হয়েছে",
  cancelled: "বাতিল",
  approved: "অনুমোদিত",
  rejected: "বাতিল",
};

export const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled"] as const;

export function statusTone(status: string): string {
  switch (status) {
    case "delivered":
    case "approved":
      return "text-accent";
    case "cancelled":
    case "rejected":
      return "text-destructive";
    case "shipped":
    case "confirmed":
      return "text-brand";
    default:
      return "text-muted-foreground";
  }
}

// Owner rule (2026-12-29): 100/80/50/20/20/20/20/30 = ৳340 per delivered order.
export const DEFAULT_LEVEL_REWARDS: { level: number; label: string }[] = [
  { level: 1, label: "৳১০০" },
  { level: 2, label: "৳৮০" },
  { level: 3, label: "৳৫০" },
  { level: 4, label: "৳২০" },
  { level: 5, label: "৳২০" },
  { level: 6, label: "৳২০" },
  { level: 7, label: "৳২০" },
  { level: 8, label: "৳৩০" },
];

export type CommissionSettings = Record<string, number>;

const DEFAULT_SETTINGS: CommissionSettings = {
  self_cashback: 0,
  level1_percent: 10,
  level1_fixed: 100,
  level2_fixed: 80,
  level3_fixed: 50,
  level4_fixed: 20,
  level5_fixed: 20,
  level6_fixed: 20,
  level7_fixed: 20,
  level8_fixed: 30,
  max_levels: 8,
  withdrawal_min: 100,
  delivery_charge_dhaka: 60,
  delivery_charge_outside: 120,
  free_delivery_min: 0,
};

export function getSetting(settings: CommissionSettings | null | undefined, key: string): number {
  const v = settings?.[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return DEFAULT_SETTINGS[key] ?? 0;
}

export function deliveryCharge(
  settings: CommissionSettings | null | undefined,
  subtotal: number,
  insideDhaka: boolean,
): number {
  const freeMin = getSetting(settings, "free_delivery_min");
  if (freeMin > 0 && subtotal >= freeMin) return 0;
  return getSetting(settings, insideDhaka ? "delivery_charge_dhaka" : "delivery_charge_outside");
}

export function settingsToLevelRewards(
  settings: CommissionSettings | null | undefined,
): { level: number; label: string }[] {
  const maxLevels = Math.max(1, Math.min(8, getSetting(settings, "max_levels")));
  const rewards: { level: number; label: string }[] = [];
  for (let i = 1; i <= maxLevels; i++) {
    if (i === 1) {
      const lv1Fixed = getSetting(settings, "level1_fixed");
      rewards.push({ level: 1, label: lv1Fixed > 0 ? `৳${lv1Fixed}` : `${getSetting(settings, "level1_percent")}% (পণ্যমূল্যের)` });
    } else {
      rewards.push({ level: i, label: `৳${getSetting(settings, `level${i}_fixed`)}` });
    }
  }
  return rewards;
}

export function normalizeBdPhone(raw: string): string {
  const bn = "০১২৩৪৫৬৭৮৯";
  let s = raw.replace(/[০-৯]/g, (d) => String(bn.indexOf(d))).replace(/[\s\-()]/g, "");
  if (s.startsWith("+880")) s = "0" + s.slice(4);
  else if (s.startsWith("8801")) s = "0" + s.slice(3);
  return s;
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]!);
  const escape = (v: unknown) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop Excel formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join("\n");
}

export function downloadCsv(filename: string, rows: Record<string, unknown>[]): void {
  const csv = toCsv(rows);
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

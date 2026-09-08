export function taka(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return "৳" + n.toLocaleString("en-BD", { maximumFractionDigits: 2 });
}

export const LEVEL_REWARDS: { level: number; label: string }[] = [
  { level: 1, label: "১০% (পণ্যমূল্যের)" },
  { level: 2, label: "৳৫০" },
  { level: 3, label: "৳৪০" },
  { level: 4, label: "৳৩০" },
  { level: 5, label: "৳২৫" },
  { level: 6, label: "৳২০" },
  { level: 7, label: "৳১৫" },
  { level: 8, label: "৳১০" },
];

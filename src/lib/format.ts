export function taka(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return "৳" + n.toLocaleString("en-BD", { maximumFractionDigits: 2 });
}

export const DEFAULT_LEVEL_REWARDS: { level: number; label: string }[] = [
  { level: 1, label: "১০% (পণ্যমূল্যের)" },
  { level: 2, label: "৳৫০" },
  { level: 3, label: "৳৪০" },
  { level: 4, label: "৳৩০" },
  { level: 5, label: "৳২৫" },
  { level: 6, label: "৳২০" },
  { level: 7, label: "৳১৫" },
  { level: 8, label: "৳১০" },
];

export type CommissionSettings = Record<string, number>;

const DEFAULT_SETTINGS: CommissionSettings = {
  self_cashback: 100,
  level1_percent: 10,
  level2_fixed: 50,
  level3_fixed: 40,
  level4_fixed: 30,
  level5_fixed: 25,
  level6_fixed: 20,
  level7_fixed: 15,
  level8_fixed: 10,
  max_levels: 8,
  withdrawal_min: 100,
};

export function getSetting(settings: CommissionSettings | null | undefined, key: keyof typeof DEFAULT_SETTINGS): number {
  const v = settings?.[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return DEFAULT_SETTINGS[key] ?? 0;
}

export function settingsToLevelRewards(settings: CommissionSettings | null | undefined): { level: number; label: string }[] {
  const maxLevels = Math.max(1, Math.min(10, getSetting(settings, "max_levels")));
  const rewards: { level: number; label: string }[] = [];
  for (let i = 1; i <= maxLevels; i++) {
    if (i === 1) {
      rewards.push({ level: 1, label: `${getSetting(settings, "level1_percent")}% (পণ্যমূল্যের)` });
    } else {
      const fixed = getSetting(settings, `level${i}_fixed` as keyof typeof DEFAULT_SETTINGS);
      rewards.push({ level: i, label: `৳${fixed}` });
    }
  }
  return rewards;
}

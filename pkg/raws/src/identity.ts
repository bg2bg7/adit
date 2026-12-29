export type CalendarSeason = "Spring" | "Summer" | "Autumn" | "Winter";

export interface CalendarDate {
  readonly year: number;
  readonly season: CalendarSeason;
  readonly dayOfSeason: number;
  readonly dayOfYear: number;
}

const CALENDAR_TICKS_PER_DAY = 1200;
const CALENDAR_DAYS_PER_SEASON = 21;
const CALENDAR_DAYS_PER_YEAR = 84;
const CALENDAR_SEASONS: readonly CalendarSeason[] = Object.freeze([
  "Spring",
  "Summer",
  "Autumn",
  "Winter",
]);

/**
 * Pure deterministic calendar calculation matching sim-core's economy clock:
 * 1,200 ticks/day, 21 days/season, 84 days/year (4 seasons).
 */
export function getCalendarDate(tick: number): CalendarDate {
  const safeTick = tick > 0 ? Math.floor(tick) : 0;
  const totalDays = Math.floor(safeTick / CALENDAR_TICKS_PER_DAY);
  const year = 1 + Math.floor(totalDays / CALENDAR_DAYS_PER_YEAR);
  const zeroBasedDayOfYear = totalDays % CALENDAR_DAYS_PER_YEAR;
  const dayOfYear = zeroBasedDayOfYear + 1;
  const seasonIdx = Math.floor(zeroBasedDayOfYear / CALENDAR_DAYS_PER_SEASON);
  const season = CALENDAR_SEASONS[seasonIdx] ?? "Spring";
  const dayOfSeason = (zeroBasedDayOfYear % CALENDAR_DAYS_PER_SEASON) + 1;
  return { year, season, dayOfSeason, dayOfYear };
}

const DWARF_FIRST_NAMES: readonly string[] = Object.freeze([
  "Urist",
  "Doren",
  "Kogan",
  "Mebzuth",
  "Ral",
  "Bembul",
  "Thikut",
  "Zasit",
  "Erush",
  "Datan",
  "Stinthad",
  "Kib",
  "Fikod",
  "Momuz",
  "Iden",
  "Sodel",
  "Lorbam",
  "Vabok",
  "Nomal",
  "Olon",
  "Aban",
  "Brim",
  "Catten",
  "Domas",
  "Etur",
  "Goden",
  "Ingiz",
  "Kadol",
  "Logem",
  "Minkot",
  "Nish",
  "Rith",
]);

const DWARF_SURNAME_PREFIXES: readonly string[] = Object.freeze(
  [
    "Iron",
    "Stone",
    "Copper",
    "Deep",
    "granite",
    "Amber",
    "Flint",
    "Bronze",
    "Slate",
    "Onyx",
    "Ash",
    "Oak",
    "Gold",
    "Silver",
    "Cinder",
    "Crag",
  ].map((s) => (s.length > 0 ? s.charAt(0).toUpperCase() + s.slice(1) : s)),
);

const DWARF_SURNAME_SUFFIXES: readonly string[] = Object.freeze([
  "beard",
  "hammer",
  "delver",
  "forge",
  "pick",
  "shield",
  "helm",
  "brow",
  "fist",
  "hearth",
  "vein",
  "anvil",
  "crag",
  "spire",
  "kiln",
  "axe",
]);

/**
 * Deterministically formats a clean-room dwarven full name from a u32 nameSeed.
 * 32 * 16 * 16 = 8,192 distinct combinations.
 */
export function formatDwarfName(nameSeed: number): string {
  const s = nameSeed >>> 0;
  const firstIdx = s & 0x1f;
  const preIdx = (s >>> 5) & 0x0f;
  const sufIdx = (s >>> 9) & 0x0f;
  const first = DWARF_FIRST_NAMES[firstIdx] ?? "Urist";
  const prefix = DWARF_SURNAME_PREFIXES[preIdx] ?? "Stone";
  const suffix = DWARF_SURNAME_SUFFIXES[sufIdx] ?? "beard";
  return `${first} ${prefix}${suffix}`;
}

import {
  BELL_SCHEDULES,
  DAYS_OF_WEEK,
  SCHOOL_INFO,
} from '../data/alkawtharDefaults';
import { DayOfWeek, SchoolClass } from '../types/timetable';
import { getClassOfficialDepartment } from './timetableAnalytics';

export type FacilityKind = 'library' | 'science_lab';
export type ScienceDiscipline = 'Biologie' | 'Chimie' | 'Physique';
export type GenderSection = 'boys' | 'girls';

export const BOYS_FACILITY_DAYS: DayOfWeek[] = ['Mercredi', 'Jeudi'];
export const GIRLS_FACILITY_DAYS: DayOfWeek[] = ['Dimanche', 'Lundi', 'Mardi'];

export interface FacilitySessionEntry {
  id: string;
  facility: FacilityKind;
  day: DayOfWeek;
  period: number;
  classId: string;
  className: string;
  genderSection: GenderSection;
  subject: string; // e.g. 'Bibliothèque' or 'Biologie' / 'Chimie' / 'Physique' / 'Physique-Chimie'
  scienceDiscipline?: ScienceDiscipline | 'Physique-Chimie';
  teacher: string;
  labRoomLabel?: string; // e.g. 'Labo Sciences', 'Labo Bio', 'Labo Chimie', 'Labo Physique', 'Bibliothèque'
  source: 'matched_timetable' | 'adapted_day' | 'manual';
  sourceNote?: string;
}

export interface ScienceClassCoverage {
  classId: string;
  className: string;
  genderSection: GenderSection;
  allowedDays: DayOfWeek[];
  disciplinesPresent: Array<ScienceDiscipline | 'Physique-Chimie'>;
  scheduledByDiscipline: Record<string, FacilitySessionEntry | null>;
  missingDisciplines: Array<ScienceDiscipline | 'Physique-Chimie'>;
}

export interface LibraryClassCoverage {
  classId: string;
  className: string;
  genderSection: GenderSection;
  allowedDays: DayOfWeek[];
  scheduled: FacilitySessionEntry | null;
  hasLibraryInTimetable: boolean;
}

export interface ScienceLabGenerationOptions {
  /**
   * 'per_subject': max 1 Biologie + max 1 Chimie + max 1 Physique per class per week (default)
   * 'one_total_per_class': max 1 science lab session total per class per week
   */
  quotaMode: 'per_subject' | 'one_total_per_class';
  /**
   * 'single_room': strictly 1 class per period across the single Science Lab
   * 'by_discipline': separate slots per lab (Labo Biologie / Labo Chimie / Labo Physique)
   * 'two_labs': up to 2 classes per period (Labo Sciences 1 & 2)
   */
  capacityMode: 'single_room' | 'two_labs' | 'by_discipline';
  /**
   * If a class's Biology/Chemistry/Physics only occurs on disallowed gender days in its current timetable,
   * automatically propose an adapted slot on an allowed day (Boys: Mer/Jeu, Girls: Dim/Lun/Mar).
   */
  allowAdaptedDayFallback: boolean;
}

export interface LibraryGenerationOptions {
  /**
   * Maximum classes allowed in Library simultaneously at the same period (default 1, or 2 if school has 2 spaces)
   */
  maxClassesPerSlot: 1 | 2;
  /**
   * Include all school classes or only classes that have a Library slot in their timetable
   */
  includeAllClasses: boolean;
  /**
   * If a class's Library slot falls on the wrong gender day or collides, adapt to a free allowed-day period.
   */
  allowAdaptedDayFallback: boolean;
}

function stripAccents(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Determines whether a class belongs to the Boys section (Mercredi & Jeudi)
 * or Girls / KG-Primary Girls section (Dimanche, Lundi, Mardi).
 */
export function isBoysClass(cls: SchoolClass): boolean {
  const dept = getClassOfficialDepartment(cls);
  if (dept === 'Secondaire_Garcons' || dept === 'Primaire_British_Garcons') {
    return true;
  }
  if (cls.section === 'Secondary_Boys') return true;
  const n = stripAccents(cls.name);
  return (
    n.includes('boys') ||
    n.includes('garcon') ||
    /\bboy\b/.test(n)
  );
}

export function getGenderSection(cls: SchoolClass): GenderSection {
  return isBoysClass(cls) ? 'boys' : 'girls';
}

export function getAllowedFacilityDays(gender: GenderSection): DayOfWeek[] {
  return gender === 'boys' ? BOYS_FACILITY_DAYS : GIRLS_FACILITY_DAYS;
}

export function isDayAllowedForGender(day: DayOfWeek, gender: GenderSection): boolean {
  return getAllowedFacilityDays(gender).includes(day);
}

/**
 * Strictly checks if a class is between Grade 7 (PEI2) and Grade 12 (DP2).
 * Excludes Pre-KG, KG1-3, PS-GS, PP1-5, G1-G6, and PEI1 (Grade 6).
 */
export function isScienceLabEligibleClass(cls: SchoolClass): boolean {
  const n = stripAccents(cls.name);

  // Explicit exclusions: KG, Maternelle, Primary G1-G6, PP1-PP5, PEI1 (Grade 6)
  if (
    cls.section === 'KG' ||
    cls.section === 'KG3_GS' ||
    /^pp\s*[1-5]\b/.test(n) ||
    /^pei\s*1\b/.test(n) ||
    /\b(g|grade\s*)[1-6]\b/.test(n) ||
    n.includes('pre-kg') ||
    n.includes('kg1') ||
    n.includes('kg2') ||
    n.includes('kg3') ||
    n === 'ps' ||
    n === 'ms' ||
    n === 'gs'
  ) {
    return false;
  }

  // Explicit inclusions: PEI2..PEI5, DP1..DP2, G7..G12, Grade 7..12, 10/11/12 American
  if (
    /\bpei\s*[2-5]\b/.test(n) ||
    /\bdp\s*[1-2]\b/.test(n) ||
    /\b(g|grade\s*)(7|8|9|10|11|12)\b/.test(n) ||
    /\b(7|8|9|10|11|12)\s*american/.test(n) ||
    n.includes('seconde') ||
    n.includes('premiere') ||
    n.includes('terminale')
  ) {
    return true;
  }

  // Secondary fallback (for any custom secondary class imported from Excel)
  return cls.section === 'Secondary_Girls' || cls.section === 'Secondary_Boys';
}

/**
 * Classifies a subject into Biologie, Chimie, Physique, or combined Physique-Chimie.
 * Returns null for non-science subjects (Maths, English, etc.).
 */
export function classifyScienceSubject(
  subjectName: string
): ScienceDiscipline | 'Physique-Chimie' | null {
  const s = stripAccents(subjectName);
  if (!s) return null;

  const hasPhys = s.includes('physic') || s.includes('physique') || s === 'phy';
  const hasChem = s.includes('chem') || s.includes('chimie') || s === 'chi';
  const hasBio =
    s.includes('biolog') ||
    s === 'bio' ||
    s.includes('svt') ||
    s.includes('life science');

  if (hasPhys && hasChem) return 'Physique-Chimie';
  if (hasBio) return 'Biologie';
  if (hasChem) return 'Chimie';
  if (hasPhys) return 'Physique';
  return null;
}

export function isLibrarySubject(subjectName: string): boolean {
  const s = stripAccents(subjectName);
  return (
    s.includes('librar') ||
    s.includes('biblioth') ||
    s.includes('biblio') ||
    s === 'lecture'
  );
}

/**
 * Generates the Science Lab timetable strictly enforcing:
 * 1. Only Grade 7 (PEI2) -> Grade 12 (DP2) classes
 * 2. Only ONE session per week of Biologie, Chimie, and Physique (or Physique-Chimie)
 * 3. Boys sections ONLY on Mercredi & Jeudi; Girls sections ONLY on Dimanche, Lundi, Mardi
 */
export function generateScienceLabSchedule(
  classes: SchoolClass[],
  options: ScienceLabGenerationOptions = {
    quotaMode: 'per_subject',
    capacityMode: 'by_discipline',
    allowAdaptedDayFallback: true,
  }
): {
  entries: FacilitySessionEntry[];
  coverage: ScienceClassCoverage[];
  unplacedCount: number;
} {
  const eligibleClasses = classes.filter(isScienceLabEligibleClass);

  interface CandidateTask {
    cls: SchoolClass;
    gender: GenderSection;
    allowedDays: DayOfWeek[];
    discipline: ScienceDiscipline | 'Physique-Chimie';
    rawSubjectName: string;
    defaultTeacher: string;
    matchingSlotsOnAllowedDays: Array<{
      day: DayOfWeek;
      period: number;
      subject: string;
      teacher: string;
    }>;
  }

  const tasks: CandidateTask[] = [];
  const coverageMap = new Map<string, ScienceClassCoverage>();

  for (const cls of eligibleClasses) {
    const gender = getGenderSection(cls);
    const allowedDays = getAllowedFacilityDays(gender);

    // Discover all science disciplines taught in this class
    const discSlots = new Map<
      ScienceDiscipline | 'Physique-Chimie',
      {
        allSlots: Array<{ day: DayOfWeek; period: number; subject: string; teacher: string }>;
        allowedSlots: Array<{ day: DayOfWeek; period: number; subject: string; teacher: string }>;
      }
    >();

    for (const day of DAYS_OF_WEEK) {
      for (let p = 1; p <= 8; p++) {
        const slot = cls.slots[`${day}_${p}`];
        if (!slot) continue;
        const disc = classifyScienceSubject(slot.subject);
        if (!disc) continue;
        if (!discSlots.has(disc)) {
          discSlots.set(disc, { allSlots: [], allowedSlots: [] });
        }
        const rec = {
          day,
          period: p,
          subject: slot.subject,
          teacher: slot.teacher,
        };
        discSlots.get(disc)!.allSlots.push(rec);
        if (allowedDays.includes(day)) {
          discSlots.get(disc)!.allowedSlots.push(rec);
        }
      }
    }

    const disciplinesPresent = Array.from(discSlots.keys());
    const scheduledByDiscipline: Record<string, FacilitySessionEntry | null> = {};
    disciplinesPresent.forEach((d) => {
      scheduledByDiscipline[d] = null;
    });

    coverageMap.set(cls.id, {
      classId: cls.id,
      className: cls.name,
      genderSection: gender,
      allowedDays,
      disciplinesPresent,
      scheduledByDiscipline,
      missingDisciplines: [],
    });

    for (const [disc, data] of discSlots.entries()) {
      const sample = data.allowedSlots[0] || data.allSlots[0];
      if (!sample) continue;
      tasks.push({
        cls,
        gender,
        allowedDays,
        discipline: disc,
        rawSubjectName: sample.subject,
        defaultTeacher: sample.teacher,
        matchingSlotsOnAllowedDays: data.allowedSlots,
      });
    }
  }

  // Sort most-constrained tasks first (fewest allowed timetable slots first)
  tasks.sort((a, b) => {
    const lenA = a.matchingSlotsOnAllowedDays.length || 99;
    const lenB = b.matchingSlotsOnAllowedDays.length || 99;
    if (lenA !== lenB) return lenA - lenB;
    return a.cls.name.localeCompare(b.cls.name);
  });

  // Track occupancy per (day, period)
  const slotOccupancy = new Map<string, FacilitySessionEntry[]>();
  const classAlreadyHasLabThisWeek = new Set<string>();
  const entries: FacilitySessionEntry[] = [];

  const getRoomBucketKey = (
    discipline: ScienceDiscipline | 'Physique-Chimie',
    day: DayOfWeek,
    period: number
  ): { canPlace: boolean; roomLabel: string } => {
    const key = `${day}_${period}`;
    const existing = slotOccupancy.get(key) || [];

    // Never allow the exact same class twice at the same (day, period)
    if (options.capacityMode === 'single_room') {
      return {
        canPlace: existing.length === 0,
        roomLabel: 'Labo Sciences',
      };
    }

    if (options.capacityMode === 'two_labs') {
      if (existing.length === 0) return { canPlace: true, roomLabel: 'Labo Sciences 1' };
      if (existing.length === 1) return { canPlace: true, roomLabel: 'Labo Sciences 2' };
      return { canPlace: false, roomLabel: '' };
    }

    // 'by_discipline': Labo Biologie, Labo Chimie, Labo Physique (max 1 class per discipline lab per period)
    const targetLab =
      discipline === 'Biologie'
        ? 'Labo Biologie'
        : discipline === 'Chimie'
        ? 'Labo Chimie'
        : discipline === 'Physique'
        ? 'Labo Physique'
        : // Physique-Chimie can use Labo Physique or Labo Chimie
          !existing.some((e) => e.labRoomLabel === 'Labo Physique')
        ? 'Labo Physique'
        : 'Labo Chimie';

    const taken = existing.some((e) => e.labRoomLabel === targetLab);
    return {
      canPlace: !taken,
      roomLabel: targetLab,
    };
  };

  const canClassBePlacedAt = (classId: string, day: DayOfWeek, period: number): boolean => {
    const key = `${day}_${period}`;
    const existing = slotOccupancy.get(key) || [];
    return !existing.some((e) => e.classId === classId);
  };

  // Pass 1: Place using exact timetable slots on allowed gender days
  const remainingTasks: CandidateTask[] = [];
  for (const task of tasks) {
    if (
      options.quotaMode === 'one_total_per_class' &&
      classAlreadyHasLabThisWeek.has(task.cls.id)
    ) {
      continue;
    }

    let placed = false;
    for (const cand of task.matchingSlotsOnAllowedDays) {
      if (!canClassBePlacedAt(task.cls.id, cand.day, cand.period)) continue;
      const check = getRoomBucketKey(task.discipline, cand.day, cand.period);
      if (check.canPlace) {
        const entry: FacilitySessionEntry = {
          id: `lab_${task.cls.id}_${task.discipline}_${cand.day}_${cand.period}`,
          facility: 'science_lab',
          day: cand.day,
          period: cand.period,
          classId: task.cls.id,
          className: task.cls.name,
          genderSection: task.gender,
          subject: cand.subject,
          scienceDiscipline: task.discipline,
          teacher: cand.teacher,
          labRoomLabel: check.roomLabel,
          source: 'matched_timetable',
        };
        const key = `${cand.day}_${cand.period}`;
        if (!slotOccupancy.has(key)) slotOccupancy.set(key, []);
        slotOccupancy.get(key)!.push(entry);
        entries.push(entry);
        classAlreadyHasLabThisWeek.add(task.cls.id);
        const cov = coverageMap.get(task.cls.id);
        if (cov) cov.scheduledByDiscipline[task.discipline] = entry;
        placed = true;
        break;
      }
    }

    if (!placed) {
      remainingTasks.push(task);
    }
  }

  // Pass 2: Fallback on allowed gender days (e.g. if class had Bio on disallowed day or lab slot was taken)
  let unplacedCount = 0;
  for (const task of remainingTasks) {
    if (
      options.quotaMode === 'one_total_per_class' &&
      classAlreadyHasLabThisWeek.has(task.cls.id)
    ) {
      continue;
    }

    let placed = false;
    if (options.allowAdaptedDayFallback) {
      // Prefer periods where the class does not already have a lab, and prefer periods 1..7 then 8
      const periodOrder = [2, 3, 4, 5, 6, 1, 7, 8];
      for (const day of task.allowedDays) {
        for (const p of periodOrder) {
          if (!canClassBePlacedAt(task.cls.id, day, p)) continue;
          const check = getRoomBucketKey(task.discipline, day, p);
          if (check.canPlace) {
            const entry: FacilitySessionEntry = {
              id: `lab_${task.cls.id}_${task.discipline}_${day}_${p}`,
              facility: 'science_lab',
              day,
              period: p,
              classId: task.cls.id,
              className: task.cls.name,
              genderSection: task.gender,
              subject: task.rawSubjectName,
              scienceDiscipline: task.discipline,
              teacher: task.defaultTeacher,
              labRoomLabel: check.roomLabel,
              source: 'adapted_day',
              sourceNote:
                task.matchingSlotsOnAllowedDays.length === 0
                  ? `Déplacé sur jour ${task.gender === 'boys' ? 'Garçons (Mer–Jeu)' : 'Filles (Dim–Mar)'}`
                  : 'Créneau ajusté pour éviter un chevauchement au labo',
            };
            const key = `${day}_${p}`;
            if (!slotOccupancy.has(key)) slotOccupancy.set(key, []);
            slotOccupancy.get(key)!.push(entry);
            entries.push(entry);
            classAlreadyHasLabThisWeek.add(task.cls.id);
            const cov = coverageMap.get(task.cls.id);
            if (cov) cov.scheduledByDiscipline[task.discipline] = entry;
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }

    if (!placed) {
      unplacedCount++;
      const cov = coverageMap.get(task.cls.id);
      if (cov) cov.missingDisciplines.push(task.discipline);
    }
  }

  return {
    entries,
    coverage: Array.from(coverageMap.values()),
    unplacedCount,
  };
}

/**
 * Generates the Library timetable strictly enforcing:
 * - Boys sections ONLY on Mercredi & Jeudi
 * - Girls sections ONLY on Dimanche, Lundi, Mardi
 * - 1 weekly Bibliothèque session per class
 */
export function generateLibrarySchedule(
  classes: SchoolClass[],
  options: LibraryGenerationOptions = {
    maxClassesPerSlot: 2,
    includeAllClasses: false,
    allowAdaptedDayFallback: true,
  }
): {
  entries: FacilitySessionEntry[];
  coverage: LibraryClassCoverage[];
  unplacedCount: number;
} {
  const slotOccupancy = new Map<string, FacilitySessionEntry[]>();
  const entries: FacilitySessionEntry[] = [];
  const coverage: LibraryClassCoverage[] = [];

  interface LibTask {
    cls: SchoolClass;
    gender: GenderSection;
    allowedDays: DayOfWeek[];
    defaultTeacher: string;
    matchingAllowedSlots: Array<{ day: DayOfWeek; period: number; teacher: string }>;
    hasLibraryInTimetable: boolean;
  }

  const tasks: LibTask[] = [];

  for (const cls of classes) {
    const gender = getGenderSection(cls);
    const allowedDays = getAllowedFacilityDays(gender);
    const allLibSlots: Array<{ day: DayOfWeek; period: number; teacher: string }> = [];
    const allowedLibSlots: Array<{ day: DayOfWeek; period: number; teacher: string }> = [];

    for (const day of DAYS_OF_WEEK) {
      for (let p = 1; p <= 8; p++) {
        const slot = cls.slots[`${day}_${p}`];
        if (!slot) continue;
        if (isLibrarySubject(slot.subject)) {
          const item = { day, period: p, teacher: slot.teacher };
          allLibSlots.push(item);
          if (allowedDays.includes(day)) {
            allowedLibSlots.push(item);
          }
        }
      }
    }

    if (allLibSlots.length === 0 && !options.includeAllClasses) {
      continue;
    }

    // Fallback teacher: language/homeroom teacher in this class
    let fallbackTeacher = allLibSlots[0]?.teacher || '';
    if (!fallbackTeacher) {
      const langSlot = Object.values(cls.slots).find((s) => {
        const sub = stripAccents(s.subject);
        return sub.includes('english') || sub.includes('francais') || sub === 'l.l' || sub.includes('arabic');
      });
      fallbackTeacher = langSlot?.teacher || Object.values(cls.slots)[0]?.teacher || 'Responsable Biblio';
    }

    tasks.push({
      cls,
      gender,
      allowedDays,
      defaultTeacher: fallbackTeacher,
      matchingAllowedSlots: allowedLibSlots,
      hasLibraryInTimetable: allLibSlots.length > 0,
    });
  }

  // Prioritize classes that already have an exact Library slot on an allowed day
  tasks.sort((a, b) => {
    const aExact = a.matchingAllowedSlots.length > 0 ? 0 : 1;
    const bExact = b.matchingAllowedSlots.length > 0 ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return a.cls.name.localeCompare(b.cls.name);
  });

  const remaining: LibTask[] = [];
  const covByClassId = new Map<string, LibraryClassCoverage>();

  for (const t of tasks) {
    covByClassId.set(t.cls.id, {
      classId: t.cls.id,
      className: t.cls.name,
      genderSection: t.gender,
      allowedDays: t.allowedDays,
      scheduled: null,
      hasLibraryInTimetable: t.hasLibraryInTimetable,
    });

    let placed = false;
    for (const cand of t.matchingAllowedSlots) {
      const key = `${cand.day}_${cand.period}`;
      const list = slotOccupancy.get(key) || [];
      if (list.length < options.maxClassesPerSlot) {
        const entry: FacilitySessionEntry = {
          id: `bib_${t.cls.id}_${cand.day}_${cand.period}`,
          facility: 'library',
          day: cand.day,
          period: cand.period,
          classId: t.cls.id,
          className: t.cls.name,
          genderSection: t.gender,
          subject: 'Bibliothèque',
          teacher: cand.teacher,
          labRoomLabel:
            options.maxClassesPerSlot > 1 && list.length === 1
              ? 'Bibliothèque (Zone 2)'
              : 'Bibliothèque',
          source: 'matched_timetable',
        };
        if (!slotOccupancy.has(key)) slotOccupancy.set(key, []);
        slotOccupancy.get(key)!.push(entry);
        entries.push(entry);
        covByClassId.get(t.cls.id)!.scheduled = entry;
        placed = true;
        break;
      }
    }

    if (!placed) remaining.push(t);
  }

  let unplacedCount = 0;
  for (const t of remaining) {
    let placed = false;
    if (options.allowAdaptedDayFallback) {
      const maxP = t.cls.section === 'KG' ? 6 : t.cls.section === 'KG3_GS' ? 7 : 8;
      // Pick the least loaded slot on allowed days first
      const candidates: Array<{ day: DayOfWeek; period: number; load: number }> = [];
      for (const day of t.allowedDays) {
        for (let p = 1; p <= maxP; p++) {
          const list = slotOccupancy.get(`${day}_${p}`) || [];
          if (list.length < options.maxClassesPerSlot) {
            candidates.push({ day, period: p, load: list.length });
          }
        }
      }
      candidates.sort((a, b) => a.load - b.load || a.period - b.period);

      if (candidates.length > 0) {
        const best = candidates[0];
        const key = `${best.day}_${best.period}`;
        const list = slotOccupancy.get(key) || [];
        const entry: FacilitySessionEntry = {
          id: `bib_${t.cls.id}_${best.day}_${best.period}`,
          facility: 'library',
          day: best.day,
          period: best.period,
          classId: t.cls.id,
          className: t.cls.name,
          genderSection: t.gender,
          subject: 'Bibliothèque',
          teacher: t.defaultTeacher,
          labRoomLabel:
            options.maxClassesPerSlot > 1 && list.length === 1
              ? 'Bibliothèque (Zone 2)'
              : 'Bibliothèque',
          source: 'adapted_day',
          sourceNote:
            t.matchingAllowedSlots.length === 0
              ? `Planifié sur jour ${t.gender === 'boys' ? 'Garçons (Mer–Jeu)' : 'Filles (Dim–Mar)'}`
              : 'Créneau décalé pour éviter la saturation',
        };
        if (!slotOccupancy.has(key)) slotOccupancy.set(key, []);
        slotOccupancy.get(key)!.push(entry);
        entries.push(entry);
        covByClassId.get(t.cls.id)!.scheduled = entry;
        placed = true;
      }
    }

    if (!placed) unplacedCount++;
  }

  for (const cov of covByClassId.values()) {
    coverage.push(cov);
  }

  return { entries, coverage, unplacedCount };
}

function esc(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getDisciplineBadgeColors(entry: FacilitySessionEntry): {
  bg: string;
  border: string;
  text: string;
  tagBg: string;
} {
  if (entry.facility === 'library') {
    return entry.genderSection === 'boys'
      ? { bg: '#eff6ff', border: '#2563eb', text: '#1e3a8a', tagBg: '#dbeafe' }
      : { bg: '#fdf2f8', border: '#db2777', text: '#831843', tagBg: '#fce7f3' };
  }
  switch (entry.scienceDiscipline) {
    case 'Biologie':
      return { bg: '#ecfdf5', border: '#059669', text: '#065f46', tagBg: '#d1fae5' };
    case 'Chimie':
      return { bg: '#fff7ed', border: '#ea580c', text: '#9a3412', tagBg: '#ffedd5' };
    case 'Physique':
      return { bg: '#f0f9ff', border: '#0284c7', text: '#075985', tagBg: '#e0f2fe' };
    default:
      return { bg: '#f5f3ff', border: '#7c3aed', text: '#4c1d95', tagBg: '#ede9fe' };
  }
}

function buildFacilitySheetHtml(params: {
  title: string;
  subtitle: string;
  ruleSummary: string;
  entries: FacilitySessionEntry[];
  schoolYear: string;
  isLastSheet: boolean;
}): string {
  const bellRows = BELL_SCHEDULES.Secondary_Girls;
  const dateStr = new Date().toLocaleDateString('fr-FR');

  const entriesByKey = new Map<string, FacilitySessionEntry[]>();
  for (const e of params.entries) {
    const k = `${e.day}_${e.period}`;
    if (!entriesByKey.has(k)) entriesByKey.set(k, []);
    entriesByKey.get(k)!.push(e);
  }

  const rowsHtml = bellRows
    .map((row) => {
      if (row.type === 'break') {
        return `<tr class="break-row">
          <td class="period-col break-cell">
            <div class="break-title">${esc(row.label)}</div>
            <div class="break-time">${esc(row.time)}</div>
          </td>
          <td colspan="5" class="break-banner">${esc(row.label)} (${esc(row.time)})</td>
        </tr>`;
      }
      const p = row.periodNumber!;
      const bgClass = p % 2 === 1 ? 'period-odd' : 'period-even';

      const dayCells = DAYS_OF_WEEK.map((day) => {
        const isBoysDay = BOYS_FACILITY_DAYS.includes(day);
        const list = entriesByKey.get(`${day}_${p}`) || [];
        const tdClass = isBoysDay ? 'slot-cell boys-col' : 'slot-cell girls-col';

        if (list.length === 0) {
          return `<td class="${tdClass}"><div class="empty-slot">—</div></td>`;
        }

        const cardsHtml = list
          .map((e) => {
            const colors = getDisciplineBadgeColors(e);
            const roomBadge = e.labRoomLabel ? `<span class="room-tag">${esc(e.labRoomLabel)}</span>` : '';
            return `<div class="entry-card" style="background:${colors.bg}; border-left: 3px solid ${colors.border}; color:${colors.text};">
              <div class="entry-top">
                <span class="cls-name">${esc(e.className)}</span>
                <span class="subj-tag" style="background:${colors.tagBg}; color:${colors.text};">${esc(e.subject)}</span>
              </div>
              <div class="entry-bottom">
                <span class="teach-name">${esc(e.teacher)}</span>
                ${roomBadge}
              </div>
            </div>`;
          })
          .join('');

        return `<td class="${tdClass}"><div class="cell-stack">${cardsHtml}</div></td>`;
      }).join('');

      return `<tr class="period-row">
        <td class="period-col ${bgClass}">
          <div class="p-num">P${p}</div>
          <div class="p-time">${esc(row.time)}</div>
        </td>
        ${dayCells}
      </tr>`;
    })
    .join('');

  return `<div class="sheet ${params.isLastSheet ? '' : 'page-break'}">
    <div class="header">
      <div class="logo-box">
        <div class="logo-circle">AL KAWTHAR</div>
      </div>
      <div class="title-box">
        <h1>${esc(params.title)}</h1>
        <p>${esc(params.subtitle)} · Année Scolaire ${esc(params.schoolYear)}</p>
        <div class="rule-bar">${esc(params.ruleSummary)}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="period-col">Période / Heure</th>
          ${DAYS_OF_WEEK.map((day) => {
            const isBoysDay = BOYS_FACILITY_DAYS.includes(day);
            return `<th class="${isBoysDay ? 'th-boys' : 'th-girls'}">
              <div class="th-day">${day}</div>
              <div class="th-gender">${isBoysDay ? 'Section Garçons' : 'Section Filles'}</div>
            </th>`;
          }).join('')}
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="footer">
      <span>Généré le ${dateStr} · Total séances planifiées : ${params.entries.length}</span>
      <span>Filles : Dimanche, Lundi, Mardi | Garçons : Mercredi, Jeudi · Al-Kawthar International Schools</span>
    </div>
  </div>`;
}

/**
 * Generates a complete, self-contained A4 Landscape printable HTML document
 * for Library, Science Lab, or Both (2 landscape pages).
 */
export function generatePrintableFacilityHtml(params: {
  mode: 'library' | 'science_lab' | 'both';
  libraryEntries: FacilitySessionEntry[];
  scienceLabEntries: FacilitySessionEntry[];
  schoolYear: string;
  autoPrint?: boolean;
}): string {
  const sheets: string[] = [];

  if (params.mode === 'science_lab' || params.mode === 'both') {
    sheets.push(
      buildFacilitySheetHtml({
        title: 'Emploi du Temps — Laboratoire de Sciences',
        subtitle: SCHOOL_INFO.subtitle,
        ruleSummary:
          'Règles officielles : Grade 7 (PEI2) → Grade 12 (DP2) · 1 séance/semaine max de Biologie, Chimie & Physique · Filles : Dim–Lun–Mar · Garçons : Mer–Jeu',
        entries: params.scienceLabEntries,
        schoolYear: params.schoolYear,
        isLastSheet: params.mode === 'science_lab',
      })
    );
  }

  if (params.mode === 'library' || params.mode === 'both') {
    sheets.push(
      buildFacilitySheetHtml({
        title: 'Emploi du Temps — Bibliothèque',
        subtitle: SCHOOL_INFO.subtitle,
        ruleSummary:
          'Règles officielles : Section Filles : Dimanche, Lundi, Mardi · Section Garçons : Mercredi, Jeudi · 1 séance hebdomadaire par classe',
        entries: params.libraryEntries,
        schoolYear: params.schoolYear,
        isLastSheet: true,
      })
    );
  }

  const docTitle =
    params.mode === 'library'
      ? 'Emploi_Bibliotheque_AlKawthar'
      : params.mode === 'science_lab'
      ? 'Emploi_Laboratoire_Sciences_AlKawthar'
      : 'Emploi_Bibliotheque_et_Labo_Sciences_AlKawthar';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>${docTitle}</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 6mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: Arial, Helvetica, sans-serif;
      margin: 0;
      padding: 10px;
      background: #ffffff;
      color: #0f172a;
    }
    .toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #0f172a;
      color: #fff;
      padding: 10px 16px;
      border-radius: 8px;
      margin-bottom: 14px;
    }
    .toolbar button {
      background: #0284c7;
      color: #fff;
      border: none;
      padding: 8px 16px;
      border-radius: 6px;
      font-weight: bold;
      cursor: pointer;
    }
    @media print {
      .toolbar { display: none !important; }
      body { padding: 0; }
    }
    .sheet {
      width: 100%;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .page-break {
      page-break-after: always;
      break-after: page;
      margin-bottom: 24px;
    }
    .header {
      position: relative;
      text-align: center;
      padding-bottom: 8px;
      min-height: 62px;
    }
    .logo-box {
      position: absolute;
      left: 6px;
      top: 0;
    }
    .logo-circle {
      width: 52px;
      height: 52px;
      border-radius: 50%;
      border: 2px solid #0f172a;
      background: #0284c7;
      color: #fff;
      font-size: 7px;
      font-weight: bold;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
    }
    .title-box h1 {
      margin: 0;
      font-size: 24px;
      font-weight: 800;
      color: #0f172a;
    }
    .title-box p {
      margin: 3px 0 0 0;
      font-size: 10.5px;
      color: #475569;
    }
    .rule-bar {
      display: inline-block;
      margin-top: 4px;
      padding: 3px 10px;
      border-radius: 4px;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      font-size: 9.5px;
      font-weight: 700;
      color: #1e293b;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 2px solid #0f172a;
      table-layout: fixed;
    }
    th, td {
      border: 1px solid #334155;
    }
    thead th {
      padding: 6px 4px;
      text-align: center;
    }
    .th-girls {
      background: #fce7f3;
      color: #831843;
    }
    .th-boys {
      background: #dbeafe;
      color: #1e3a8a;
    }
    .th-day {
      font-size: 14px;
      font-weight: 800;
    }
    .th-gender {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      margin-top: 2px;
    }
    .period-col {
      width: 96px;
      text-align: center;
      background: #e2e8f0;
    }
    .period-odd { background: #bceeff; }
    .period-even { background: #8ec5fe; }
    .p-num { font-size: 13px; font-weight: 800; }
    .p-time { font-size: 9.5px; font-weight: 700; margin-top: 2px; }
    .break-row { height: 24px; background: #cbd5e1; }
    .break-cell { background: #cbd5e1; }
    .break-title, .break-time { font-size: 8.5px; font-weight: 700; }
    .break-banner {
      background: #e2e8f0;
      text-align: center;
      font-size: 9.5px;
      font-weight: 700;
      color: #334155;
    }
    .period-row { height: 54px; }
    .slot-cell { padding: 2px; vertical-align: top; }
    .girls-col { background: #fffafb; }
    .boys-col { background: #f8fbff; }
    .empty-slot {
      text-align: center;
      color: #cbd5e1;
      font-size: 11px;
      padding-top: 14px;
    }
    .cell-stack {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .entry-card {
      padding: 3px 5px;
      border-radius: 3px;
      border: 1px solid #cbd5e1;
      font-size: 9.5px;
      line-height: 1.2;
    }
    .entry-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 3px;
    }
    .cls-name {
      font-weight: 800;
      font-size: 10px;
    }
    .subj-tag {
      font-weight: 700;
      font-size: 8.5px;
      padding: 1px 4px;
      border-radius: 3px;
      white-space: nowrap;
    }
    .entry-bottom {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: 2px;
      font-size: 8.5px;
      color: #334155;
    }
    .teach-name {
      font-weight: 600;
    }
    .room-tag {
      font-size: 7.5px;
      font-weight: 700;
      color: #475569;
    }
    .footer {
      display: flex;
      justify-content: space-between;
      font-size: 9.5px;
      font-weight: 600;
      color: #334155;
      margin-top: 6px;
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div><strong>Al-Kawthar International Schools</strong> — Impression Paysage A4 (Bibliothèque & Laboratoire Sciences)</div>
    <button onclick="window.print()">Imprimer / Enregistrer en PDF Paysage</button>
  </div>
  ${sheets.join('\n')}
  ${params.autoPrint ? '<script>setTimeout(() => { window.print(); }, 350);</script>' : ''}
</body>
</html>`;
}

/**
 * Triggers instant browser print of an HTML string using an isolated hidden iframe
 * (safe inside embedded iframes without using window.open!).
 */
export function printHtmlDocumentViaIframe(htmlContent: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(htmlContent);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error('Iframe print error:', err);
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 2000);
    }
  }, 300);
}

/**
 * Generates a styled Excel (.xls) document for Library or Science Lab schedule.
 */
export function generateStyledExcelForFacility(params: {
  facility: FacilityKind;
  entries: FacilitySessionEntry[];
  schoolYear: string;
}): string {
  const title =
    params.facility === 'library'
      ? `Emploi du Temps Bibliothèque — ${params.schoolYear}`
      : `Emploi du Temps Laboratoire Sciences (G7/PEI2 → G12/DP2) — ${params.schoolYear}`;

  const entriesByKey = new Map<string, FacilitySessionEntry[]>();
  for (const e of params.entries) {
    const k = `${e.day}_${e.period}`;
    if (!entriesByKey.has(k)) entriesByKey.set(k, []);
    entriesByKey.get(k)!.push(e);
  }

  const bellRows = BELL_SCHEDULES.Secondary_Girls.filter((r) => r.type === 'period');

  const rowsHtml = bellRows
    .map((row) => {
      const p = row.periodNumber!;
      const tds = DAYS_OF_WEEK.map((day) => {
        const list = entriesByKey.get(`${day}_${p}`) || [];
        if (list.length === 0) return '<td style="text-align:center;color:#94a3b8;">—</td>';
        const lines = list
          .map(
            (e) =>
              `<div style="margin-bottom:3px;"><strong>${esc(e.className)}</strong> · ${esc(
                e.subject
              )}<br/><span style="font-size:9pt;color:#334155;">${esc(e.teacher)}${
                e.labRoomLabel ? ` (${esc(e.labRoomLabel)})` : ''
              }</span></div>`
          )
          .join('');
        const bg = BOYS_FACILITY_DAYS.includes(day) ? '#eff6ff' : '#fdf2f8';
        return `<td style="background-color:${bg};vertical-align:top;">${lines}</td>`;
      }).join('');

      return `<tr>
        <td style="background-color:#bceeff;font-weight:bold;text-align:center;">P${p}<br/><span style="font-size:8.5pt;">${esc(
        row.time
      )}</span></td>
        ${tds}
      </tr>`;
    })
    .join('');

  return `<html xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:x="urn:schemas-microsoft-com:office:excel"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
  <style>
    body { font-family: Calibri, Arial, sans-serif; font-size: 10.5pt; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1pt solid #334155; padding: 6px; }
  </style>
</head>
<body>
  <table>
    <tr>
      <td colspan="6" style="background-color:#0f172a;color:#ffffff;font-size:14pt;font-weight:bold;padding:10px;">${esc(
        title
      )}</td>
    </tr>
    <tr>
      <td colspan="6" style="background-color:#1e293b;color:#e2e8f0;font-size:9.5pt;">
        ${esc(SCHOOL_INFO.subtitle)} · Filles : Dimanche, Lundi, Mardi | Garçons : Mercredi, Jeudi
      </td>
    </tr>
    <tr>
      <th style="background-color:#334155;color:#ffffff;">Période</th>
      <th style="background-color:#fce7f3;color:#831843;">Dimanche (Filles)</th>
      <th style="background-color:#fce7f3;color:#831843;">Lundi (Filles)</th>
      <th style="background-color:#fce7f3;color:#831843;">Mardi (Filles)</th>
      <th style="background-color:#dbeafe;color:#1e3a8a;">Mercredi (Garçons)</th>
      <th style="background-color:#dbeafe;color:#1e3a8a;">Jeudi (Garçons)</th>
    </tr>
    ${rowsHtml}
  </table>
</body>
</html>`;
}

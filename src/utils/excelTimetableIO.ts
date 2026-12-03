import * as XLSX from 'xlsx';
import { DAYS_OF_WEEK } from '../data/alkawtharDefaults';
import {
  DayOfWeek,
  LessonSlot,
  SchoolCategory,
  SchoolClass,
  SectionType,
} from '../types/timetable';

export interface ImportedExcelRow {
  id: string;
  rowNumber: number;
  className: string;
  day: DayOfWeek | '';
  rawDay: string;
  period: number;
  subject: string;
  teacher: string;
  room?: string;
  assistantTeacher?: string;
  subSubject?: string;
  subTeacher?: string;
  errors: string[];
  warnings: string[];
}

export interface ParsedExcelWorkbookResult {
  fileName: string;
  sheetNames: string[];
  selectedSheet: string;
  rows: ImportedExcelRow[];
  detectedColumns: {
    classCol?: string;
    dayCol?: string;
    periodCol?: string;
    subjectCol?: string;
    teacherCol?: string;
    roomCol?: string;
    assistantCol?: string;
  };
  globalIssues: string[];
}

const DAY_ALIASES: Record<string, DayOfWeek> = {
  dimanche: 'Dimanche',
  dim: 'Dimanche',
  sunday: 'Dimanche',
  sun: 'Dimanche',
  su: 'Dimanche',
  '1': 'Dimanche',
  الاحد: 'Dimanche',
  الأحد: 'Dimanche',
  احد: 'Dimanche',

  lundi: 'Lundi',
  lun: 'Lundi',
  monday: 'Lundi',
  mon: 'Lundi',
  mo: 'Lundi',
  '2': 'Lundi',
  الاثنين: 'Lundi',
  الإثنين: 'Lundi',
  اثنين: 'Lundi',

  mardi: 'Mardi',
  mar: 'Mardi',
  tuesday: 'Mardi',
  tue: 'Mardi',
  tues: 'Mardi',
  tu: 'Mardi',
  '3': 'Mardi',
  الثلاثاء: 'Mardi',
  ثلاثاء: 'Mardi',

  mercredi: 'Mercredi',
  mer: 'Mercredi',
  wednesday: 'Mercredi',
  wed: 'Mercredi',
  we: 'Mercredi',
  '4': 'Mercredi',
  الاربعاء: 'Mercredi',
  الأربعاء: 'Mercredi',
  اربعاء: 'Mercredi',

  jeudi: 'Jeudi',
  jeu: 'Jeudi',
  thursday: 'Jeudi',
  thu: 'Jeudi',
  thur: 'Jeudi',
  thurs: 'Jeudi',
  th: 'Jeudi',
  '5': 'Jeudi',
  الخميس: 'Jeudi',
  خميس: 'Jeudi',
};

function stripAccents(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export function normalizeDayName(raw: string): DayOfWeek | '' {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (DAYS_OF_WEEK.includes(clean as DayOfWeek)) return clean as DayOfWeek;
  const noAccent = stripAccents(clean);
  if (DAY_ALIASES[noAccent]) return DAY_ALIASES[noAccent];
  if (DAY_ALIASES[clean]) return DAY_ALIASES[clean];
  // Partial prefix match
  for (const [alias, day] of Object.entries(DAY_ALIASES)) {
    if (alias.length >= 3 && noAccent.startsWith(alias)) {
      return day;
    }
  }
  return '';
}

export function normalizePeriodNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  const str = String(raw || '').trim();
  if (!str) return NaN;
  const match = str.match(/\d+/);
  if (!match) return NaN;
  return Number(match[0]);
}

export function inferSectionAndCategoryForClassName(className: string): {
  section: SectionType;
  category: Exclude<SchoolCategory, 'ALL'>;
} {
  const n = stripAccents(className);
  const isBoys =
    n.includes('boys') ||
    n.includes('garcon') ||
    n.includes('boy') ||
    n.endsWith(' b') ||
    n.includes('(g)');

  if (
    n.includes('kg3') ||
    n === 'gs' ||
    n.includes('grande section')
  ) {
    return { section: 'KG3_GS', category: 'KG_Maternelle' };
  }
  if (
    n.includes('pre-kg') ||
    n.includes('prekg') ||
    n.includes('kg1') ||
    n.includes('kg2') ||
    n.includes('kg') ||
    n === 'ps' ||
    n === 'ms' ||
    n.includes('maternelle')
  ) {
    return { section: 'KG', category: 'KG_Maternelle' };
  }
  if (
    n.startsWith('pp') ||
    /^pei\s*1\b/.test(n) ||
    n.includes('cp') ||
    n.includes('ce1') ||
    n.includes('ce2') ||
    n.includes('cm1') ||
    n.includes('cm2')
  ) {
    if (isBoys && /^pei\s*1\b/.test(n)) {
      return { section: 'Secondary_Boys', category: 'Secondaire_Garcons' };
    }
    return { section: 'Primary', category: 'Primaire_Francais' };
  }

  const isSecondary =
    /^pei\s*[2-5]/.test(n) ||
    /^dp\s*[1-2]/.test(n) ||
    /\b(g|grade\s*)(7|8|9|10|11|12)\b/.test(n) ||
    n.includes('american') ||
    n.includes('am.') ||
    n.includes('seconde') ||
    n.includes('premiere') ||
    n.includes('terminale');

  if (isSecondary) {
    return isBoys
      ? { section: 'Secondary_Boys', category: 'Secondaire_Garcons' }
      : { section: 'Secondary_Girls', category: 'Secondaire_Filles' };
  }

  return isBoys
    ? { section: 'Primary', category: 'Primaire_British_Garcons' }
    : { section: 'Primary', category: 'Primaire_British_Filles' };
}

export function slugifyClassId(name: string): string {
  const base = stripAccents(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (base || `classe-${Date.now()}`).slice(0, 120);
}

function matchColumnIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => stripAccents(h).replace(/[^a-z0-9\u0600-\u06FF]/g, ''));
  for (const cand of candidates) {
    const c = stripAccents(cand).replace(/[^a-z0-9\u0600-\u06FF]/g, '');
    const exactIdx = normalized.findIndex((h) => h === c);
    if (exactIdx !== -1) return exactIdx;
  }
  for (const cand of candidates) {
    const c = stripAccents(cand).replace(/[^a-z0-9\u0600-\u06FF]/g, '');
    const partialIdx = normalized.findIndex((h) => h.includes(c) && c.length >= 3);
    if (partialIdx !== -1) return partialIdx;
  }
  return -1;
}

export function validateImportedRows(rawRows: ImportedExcelRow[]): ImportedExcelRow[] {
  const seenClassSlot = new Map<string, number>();
  const seenTeacherSlot = new Map<string, string>();

  return rawRows.map((row) => {
    const errors: string[] = [];
    const warnings: string[] = [];

    const cls = row.className.trim();
    const subj = row.subject.trim();
    const teach = row.teacher.trim();

    if (!cls) errors.push('Nom de classe manquant');
    if (!row.day) {
      errors.push(`Jour invalide "${row.rawDay}" (attendu : Dimanche → Jeudi)`);
    }
    if (!Number.isFinite(row.period) || row.period < 1 || row.period > 8) {
      errors.push(`Période invalide "${row.period}" (1 à 8)`);
    }
    if (!subj) errors.push('Matière manquante');
    if (!teach) warnings.push('Enseignant vide (sera marqué "Non affecté")');

    if (cls && row.day && row.period >= 1 && row.period <= 8) {
      const slotKey = `${cls.toLowerCase()}__${row.day}_${row.period}`;
      if (seenClassSlot.has(slotKey)) {
        warnings.push(
          `Doublon classe sur ${row.day} P${row.period} (déjà vu ligne ${seenClassSlot.get(slotKey)})`
        );
      } else {
        seenClassSlot.set(slotKey, row.rowNumber);
      }

      if (teach && teach.toLowerCase() !== 'non affecté') {
        const tKey = `${teach.toLowerCase()}__${row.day}_${row.period}`;
        const prevCls = seenTeacherSlot.get(tKey);
        if (prevCls && prevCls.toLowerCase() !== cls.toLowerCase()) {
          warnings.push(
            `Conflit potentiel : ${teach} est déjà en ${prevCls} le ${row.day} P${row.period}`
          );
        } else {
          seenTeacherSlot.set(tKey, cls);
        }
      }
    }

    return {
      ...row,
      className: cls,
      subject: subj,
      teacher: teach,
      errors,
      warnings,
    };
  });
}

function parse2DMatrixToRows(
  matrix: unknown[][],
  fileName: string,
  sheetNames: string[],
  selectedSheet: string
): ParsedExcelWorkbookResult {
  const globalIssues: string[] = [];
  const nonEmptyRows = matrix.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== '')
  );

  if (nonEmptyRows.length === 0) {
    return {
      fileName,
      sheetNames,
      selectedSheet,
      rows: [],
      detectedColumns: {},
      globalIssues: ['La feuille sélectionnée est vide.'],
    };
  }

  // Find header row (usually row 0, or first row containing "classe" / "jour" / "matiere")
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(5, nonEmptyRows.length); i++) {
    const joined = nonEmptyRows[i].map((c) => stripAccents(String(c ?? ''))).join(' ');
    if (
      (joined.includes('classe') || joined.includes('class')) &&
      (joined.includes('jour') || joined.includes('day') || joined.includes('matiere') || joined.includes('subject'))
    ) {
      headerRowIdx = i;
      break;
    }
  }

  const headerCells = nonEmptyRows[headerRowIdx].map((c) => String(c ?? '').trim());

  let classIdx = matchColumnIndex(headerCells, ['classe', 'classes', 'class', 'grade', 'niveau', 'الصف', 'الفصل']);
  let dayIdx = matchColumnIndex(headerCells, ['jours', 'jour', 'day', 'days', 'اليوم']);
  let periodIdx = matchColumnIndex(headerCells, ['periode', 'periodes', 'period', 'periods', 'heure', 'creneau', 'p', 'الحصة']);
  let subjectIdx = matchColumnIndex(headerCells, ['matiere', 'matieres', 'matiere_principale', 'subject', 'cours', 'المادة']);
  let teacherIdx = matchColumnIndex(headerCells, ['enseignant', 'enseignants', 'enseignant_principal', 'professeur', 'prof', 'teacher', 'المعلم', 'الاستاذ']);
  const roomIdx = matchColumnIndex(headerCells, ['salle', 'room', 'local', 'labo', 'القاعة']);
  const assistantIdx = matchColumnIndex(headerCells, ['assistant', 'assistante', 'co_enseignant', 'coenseignant', 'at']);
  const subSubjectIdx = matchColumnIndex(headerCells, ['sous_matiere', 'sous_matiere_groupe', 'sub_subject', 'groupe2']);
  const subTeacherIdx = matchColumnIndex(headerCells, ['sous_enseignant', 'sub_teacher', 'prof2']);

  let dataStartIdx = headerRowIdx + 1;

  // Fallback to positional 5-column mapping (Classe, Jours, Periode, Matiere, Enseignant) if no recognizable header
  const headerRecognized =
    classIdx !== -1 && dayIdx !== -1 && periodIdx !== -1 && subjectIdx !== -1;

  if (!headerRecognized) {
    // Check if row 0 itself looks like data (column 1 is a valid day)
    const firstRowLooksLikeData =
      nonEmptyRows[0].length >= 5 &&
      Boolean(normalizeDayName(String(nonEmptyRows[0][1] ?? '')));

    classIdx = 0;
    dayIdx = 1;
    periodIdx = 2;
    subjectIdx = 3;
    teacherIdx = 4;
    dataStartIdx = firstRowLooksLikeData ? 0 : 1;

    if (!firstRowLooksLikeData && headerCells.length < 5) {
      globalIssues.push(
        'Colonnes non détectées automatiquement. Format attendu : Classe | Jours | Periode | Matiere | Enseignant.'
      );
    }
  }

  const parsed: ImportedExcelRow[] = [];

  for (let i = dataStartIdx; i < nonEmptyRows.length; i++) {
    const r = nonEmptyRows[i];
    const className = String(r[classIdx] ?? '').trim();
    const rawDay = String(r[dayIdx] ?? '').trim();
    const day = normalizeDayName(rawDay);
    const period = normalizePeriodNumber(r[periodIdx]);
    const subject = String(r[subjectIdx] ?? '').trim();
    const teacher = teacherIdx !== -1 ? String(r[teacherIdx] ?? '').trim() : '';
    const room = roomIdx !== -1 ? String(r[roomIdx] ?? '').trim() : undefined;
    const assistantTeacher =
      assistantIdx !== -1 ? String(r[assistantIdx] ?? '').trim() : undefined;
    const subSubject =
      subSubjectIdx !== -1 ? String(r[subSubjectIdx] ?? '').trim() : undefined;
    const subTeacher =
      subTeacherIdx !== -1 ? String(r[subTeacherIdx] ?? '').trim() : undefined;

    // Skip totally empty rows
    if (!className && !rawDay && !subject && !teacher) continue;

    parsed.push({
      id: `imp_${i}_${Math.random().toString(36).slice(2, 7)}`,
      rowNumber: i + 1,
      className,
      day,
      rawDay,
      period,
      subject,
      teacher,
      room: room || undefined,
      assistantTeacher: assistantTeacher || undefined,
      subSubject: subSubject || undefined,
      subTeacher: subTeacher || undefined,
      errors: [],
      warnings: [],
    });
  }

  return {
    fileName,
    sheetNames,
    selectedSheet,
    rows: validateImportedRows(parsed),
    detectedColumns: {
      classCol: headerCells[classIdx] || 'Col 1 (Classe)',
      dayCol: headerCells[dayIdx] || 'Col 2 (Jours)',
      periodCol: headerCells[periodIdx] || 'Col 3 (Periode)',
      subjectCol: headerCells[subjectIdx] || 'Col 4 (Matiere)',
      teacherCol:
        teacherIdx !== -1 ? headerCells[teacherIdx] || 'Col 5 (Enseignant)' : undefined,
      roomCol: roomIdx !== -1 ? headerCells[roomIdx] : undefined,
      assistantCol: assistantIdx !== -1 ? headerCells[assistantIdx] : undefined,
    },
    globalIssues,
  };
}

export function parseExcelArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  preferredSheetName?: string
): ParsedExcelWorkbookResult {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetNames = wb.SheetNames || [];
  const selectedSheet =
    preferredSheetName && sheetNames.includes(preferredSheetName)
      ? preferredSheetName
      : sheetNames[0] || '';

  if (!selectedSheet) {
    return {
      fileName,
      sheetNames: [],
      selectedSheet: '',
      rows: [],
      detectedColumns: {},
      globalIssues: ['Aucune feuille trouvée dans ce fichier Excel.'],
    };
  }

  const ws = wb.Sheets[selectedSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  return parse2DMatrixToRows(matrix, fileName, sheetNames, selectedSheet);
}

export function parsePastedSpreadsheetText(rawText: string): ParsedExcelWorkbookResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const matrix = lines.map((line) => {
    // Detect separator (tab preferred for Excel copy-paste, then semicolon, then comma)
    const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    return line
      .split(sep)
      .map((cell) => cell.replace(/^"|"$/g, '').trim());
  });

  return parse2DMatrixToRows(matrix, 'Copier-Coller Excel', ['Feuille 1'], 'Feuille 1');
}

/**
 * Exports all current school timetables to a genuine .xlsx Excel workbook
 * using the exact 5 columns requested: Classe, Jours, Periode, Matiere, Enseignant
 * (plus optional Salle & Assistant columns on a second reference sheet or seamlessly readable).
 */
export function downloadCurrentTimetableAsXlsx(
  classes: SchoolClass[],
  schoolYear: string
): void {
  const rows: Array<Record<string, string | number>> = [];

  for (const cls of classes) {
    for (const day of DAYS_OF_WEEK) {
      for (let p = 1; p <= 8; p++) {
        const slot = cls.slots[`${day}_${p}`];
        if (!slot) continue;
        rows.push({
          Classe: cls.name,
          Jours: day,
          Periode: p,
          Matiere: slot.subject,
          Enseignant: slot.teacher,
        });
      }
    }
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows, {
    header: ['Classe', 'Jours', 'Periode', 'Matiere', 'Enseignant'],
  });
  ws['!cols'] = [
    { wch: 22 },
    { wch: 14 },
    { wch: 10 },
    { wch: 24 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Emplois_du_Temps');

  XLSX.writeFile(wb, `AlKawthar_Emplois_du_Temps_${schoolYear}.xlsx`);
}

/**
 * Downloads a clean ready-to-fill .xlsx template with exact headers:
 * Classe, Jours, Periode, Matiere, Enseignant
 */
export function downloadExcelImportTemplate(): void {
  const sampleRows = [
    {
      Classe: 'PEI2',
      Jours: 'Dimanche',
      Periode: 1,
      Matiere: 'Physique chimie',
      Enseignant: 'Maryam',
    },
    {
      Classe: 'PEI2',
      Jours: 'Dimanche',
      Periode: 2,
      Matiere: 'Library',
      Enseignant: 'Nisrine Ben Hamed',
    },
    {
      Classe: 'G7',
      Jours: 'Lundi',
      Periode: 3,
      Matiere: 'Biology',
      Enseignant: 'Tochi',
    },
    {
      Classe: 'G7 Boys',
      Jours: 'Mercredi',
      Periode: 2,
      Matiere: 'Chemistry',
      Enseignant: 'Zine',
    },
    {
      Classe: 'PEI4 Garçons',
      Jours: 'Jeudi',
      Periode: 3,
      Matiere: 'Library',
      Enseignant: 'Youssif',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows, {
    header: ['Classe', 'Jours', 'Periode', 'Matiere', 'Enseignant'],
  });
  ws['!cols'] = [
    { wch: 20 },
    { wch: 14 },
    { wch: 10 },
    { wch: 22 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Emplois_du_Temps');

  const helpRows = [
    { Colonne: 'Classe', Format: 'Nom exact de la classe (ex: PEI2, G7, G7 Boys, DP2 Garçons, Pre-KG...)' },
    { Colonne: 'Jours', Format: 'Dimanche, Lundi, Mardi, Mercredi, Jeudi (accepte aussi anglais/arabe)' },
    { Colonne: 'Periode', Format: 'Numéro de période de 1 à 8 (ou P1 à P8)' },
    { Colonne: 'Matiere', Format: 'Nom de la matière (Maths, Biologie, Chemistry, Physics, Library, etc.)' },
    { Colonne: 'Enseignant', Format: 'Nom de l’enseignant (si nouveau, sera créé automatiquement)' },
  ];
  const wsHelp = XLSX.utils.json_to_sheet(helpRows);
  wsHelp['!cols'] = [{ wch: 16 }, { wch: 70 }];
  XLSX.utils.book_append_sheet(wb, wsHelp, 'Instructions');

  XLSX.writeFile(wb, 'Modele_Import_Emplois_du_Temps.xlsx');
}

/**
 * Applies validated ImportedExcelRows to the existing school classes array according to the chosen mode.
 */
export function buildClassesFromExcelImport(params: {
  existingClasses: SchoolClass[];
  rows: ImportedExcelRow[];
  mode: 'update_classes' | 'merge_slots' | 'replace_all';
  customSectionOverrides?: Record<string, SectionType>;
  updatedBy?: string;
}): {
  nextClasses: SchoolClass[];
  updatedClassNames: string[];
  createdClassNames: string[];
  importedSlotCount: number;
} {
  const validRows = params.rows.filter(
    (r) =>
      r.errors.length === 0 &&
      r.className.trim() &&
      r.day &&
      r.period >= 1 &&
      r.period <= 8 &&
      r.subject.trim()
  );

  // Group rows by normalized class name
  const grouped = new Map<string, { displayName: string; rows: ImportedExcelRow[] }>();
  for (const r of validRows) {
    const key = r.className.trim().toLowerCase();
    if (!grouped.has(key)) {
      grouped.set(key, { displayName: r.className.trim(), rows: [] });
    }
    grouped.get(key)!.rows.push(r);
  }

  const existingByLower = new Map<string, SchoolClass>();
  for (const c of params.existingClasses) {
    existingByLower.set(c.name.trim().toLowerCase(), c);
  }

  const updatedClassNames: string[] = [];
  const createdClassNames: string[] = [];
  let importedSlotCount = 0;

  const buildSlotsMap = (
    baseSlots: Record<string, LessonSlot>,
    classRows: ImportedExcelRow[],
    defaultRoom: string
  ) => {
    const slots: Record<string, LessonSlot> = { ...baseSlots };
    for (const r of classRows) {
      const slotKey = `${r.day}_${r.period}`;
      const newSlot: LessonSlot = {
        subject: r.subject.trim(),
        teacher: r.teacher.trim() || 'Non affecté',
        room: r.room?.trim() || defaultRoom,
      };
      if (r.assistantTeacher?.trim()) {
        newSlot.assistantTeacher = r.assistantTeacher.trim();
      }
      if (r.subSubject?.trim() && r.subTeacher?.trim()) {
        newSlot.subSubject = r.subSubject.trim();
        newSlot.subTeacher = r.subTeacher.trim();
        newSlot.isIntercalated = true;
      }
      slots[slotKey] = newSlot;
      importedSlotCount++;
    }
    return slots;
  };

  if (params.mode === 'replace_all') {
    const nextClasses: SchoolClass[] = [];
    const usedIds = new Set<string>();

    for (const [lowerName, group] of grouped.entries()) {
      const existing = existingByLower.get(lowerName);
      const inferred = inferSectionAndCategoryForClassName(group.displayName);
      const section =
        params.customSectionOverrides?.[group.displayName] ||
        existing?.section ||
        inferred.section;

      let id = existing?.id || slugifyClassId(group.displayName);
      while (usedIds.has(id)) {
        id = `${id}-${usedIds.size}`;
      }
      usedIds.add(id);

      const room = existing?.room || `Salle ${group.displayName}`;
      const slots = buildSlotsMap({}, group.rows, room);

      if (existing) {
        updatedClassNames.push(group.displayName);
      } else {
        createdClassNames.push(group.displayName);
      }

      nextClasses.push({
        ...(existing || {}),
        id,
        name: group.displayName,
        section,
        category: existing?.category || inferred.category,
        room,
        visibility: 'school',
        slots,
        updatedBy: params.updatedBy || 'excel_import',
      });
    }

    return {
      nextClasses,
      updatedClassNames,
      createdClassNames,
      importedSlotCount,
    };
  }

  // Modes: 'update_classes' or 'merge_slots'
  const nextClasses: SchoolClass[] = params.existingClasses.map((cls) => {
    const key = cls.name.trim().toLowerCase();
    const group = grouped.get(key);
    if (!group) return cls;

    updatedClassNames.push(cls.name);
    const baseSlots = params.mode === 'update_classes' ? {} : cls.slots;
    const nextSlots = buildSlotsMap(baseSlots, group.rows, cls.room);
    return {
      ...cls,
      slots: nextSlots,
      updatedBy: params.updatedBy || cls.updatedBy,
    };
  });

  const usedIds = new Set(nextClasses.map((c) => c.id));
  for (const [lowerName, group] of grouped.entries()) {
    if (existingByLower.has(lowerName)) continue;

    const inferred = inferSectionAndCategoryForClassName(group.displayName);
    const section =
      params.customSectionOverrides?.[group.displayName] || inferred.section;

    let id = slugifyClassId(group.displayName);
    while (usedIds.has(id)) {
      id = `${id}-${usedIds.size}`;
    }
    usedIds.add(id);

    const room = `Salle ${group.displayName}`;
    const slots = buildSlotsMap({}, group.rows, room);
    createdClassNames.push(group.displayName);

    nextClasses.push({
      id,
      name: group.displayName,
      section,
      category: inferred.category,
      room,
      visibility: 'school',
      slots,
      updatedBy: params.updatedBy || 'excel_import',
    });
  }

  return {
    nextClasses,
    updatedClassNames,
    createdClassNames,
    importedSlotCount,
  };
}

// Competency framework and pure roll-ups, ported from the legacy registry page. Item, domain and
// milestone IDs are stored server-side in each fellow assessment, so they must never change.

export interface Competency {
  id: string;
  cat: "Acquisition" | "Interpretation" | "Integration" | "Procedure";
  label: string;
}

export interface Domain {
  /** Must mirror the Worker VALID_DOMAINS and the logbook domain IDs. */
  id: string;
  label: string;
  ref: string;
  scanTarget: number;
  items: readonly Competency[];
}

export interface Assessment {
  levels: Record<string, number>;
  scans: Record<string, number>;
  milestones: Record<string, boolean>;
  notes: string;
}

export interface Fellow extends Assessment {
  id: string;
  name: string;
  cohort: string;
  code: string;
  /** Proctored cases per domain, counted by the Worker from the logbook. */
  logCounts: Record<string, number>;
}

export const FRAMEWORK: readonly Domain[] = [
  {
    id: 'echo', label: 'Basic Critical Care Echocardiography', ref: 'LUCC Delphi · ACCP/SRLF', scanTarget: 30,
    items: [
      { id: 'plax',  cat: 'Acquisition',    label: 'Parasternal long-axis (PLAX)' },
      { id: 'psax',  cat: 'Acquisition',    label: 'Parasternal short-axis, mid-papillary (PSAX)' },
      { id: 'a4c',   cat: 'Acquisition',    label: 'Apical 4-chamber (A4C)' },
      { id: 'sc4c',  cat: 'Acquisition',    label: 'Subcostal 4-chamber' },
      { id: 'ivcax', cat: 'Acquisition',    label: 'IVC long-axis' },
      { id: 'lvfn',  cat: 'Interpretation', label: 'Qualitative LV systolic function (hyperdynamic → severely reduced)' },
      { id: 'rvfn',  cat: 'Interpretation', label: 'RV dilation / acute cor pulmonale (RV:LV, septal flattening)' },
      { id: 'peri',  cat: 'Interpretation', label: 'Pericardial effusion & tamponade physiology' },
      { id: 'ivcin', cat: 'Interpretation', label: 'IVC size & respiratory variation (preload assessment)' },
      { id: 'valv',  cat: 'Interpretation', label: 'Gross valvular pathology — recognize & refer for formal echo' },
      { id: 'shock', cat: 'Integration',    label: 'Shock categorization & integration with clinical data' }
    ]
  },
  {
    id: 'lung', label: 'Lung & Pleural Ultrasound', ref: 'ACCP/SRLF modules 1–2', scanTarget: 25,
    items: [
      { id: 'zones', cat: 'Acquisition',    label: 'Systematic multi-zone exam (anterior / lateral / posterolateral)' },
      { id: 'ptx',   cat: 'Interpretation', label: 'Lung sliding, lung point, M-mode — pneumothorax' },
      { id: 'blines',cat: 'Interpretation', label: 'A-line vs B-line profiles / interstitial syndrome' },
      { id: 'effus', cat: 'Interpretation', label: 'Pleural effusion — identification & quantification' },
      { id: 'consol',cat: 'Interpretation', label: 'Consolidation vs atelectasis' }
    ]
  },
  {
    id: 'abd', label: 'Abdominal Ultrasound', ref: 'ACCP/SRLF module 3', scanTarget: 25,
    items: [
      { id: 'fluid', cat: 'Interpretation', label: 'Free fluid exam (RUQ / LUQ / pelvis)' },
      { id: 'bladder', cat: 'Interpretation', label: 'Bladder volume / urinary retention assessment' },
      { id: 'hydro', cat: 'Interpretation', label: 'Hydronephrosis screen' }
    ]
  },
  {
    id: 'vasc', label: 'Vascular Diagnostic Ultrasound', ref: 'ACCP/SRLF module 4', scanTarget: 25,
    items: [
      { id: 'dvtfem', cat: 'Acquisition',    label: 'Compression DVT exam — common femoral region' },
      { id: 'dvtpop', cat: 'Acquisition',    label: 'Compression DVT exam — popliteal region' },
      { id: 'preccann', cat: 'Interpretation', label: 'Pre-cannulation vessel assessment (patency, anatomy)' }
    ]
  },
  {
    id: 'proc', label: 'Procedural Guidance', ref: 'ACGME 2024 · program requirement', scanTarget: 10,
    items: [
      { id: 'cvcij',  cat: 'Procedure', label: 'Real-time US-guided CVC — internal jugular' },
      { id: 'cvcfem', cat: 'Procedure', label: 'Real-time US-guided CVC — femoral' },
      { id: 'art',    cat: 'Procedure', label: 'US-guided arterial line' },
      { id: 'piv',    cat: 'Procedure', label: 'US-guided peripheral IV' },
      { id: 'marking',cat: 'Procedure', label: 'Thoracentesis / paracentesis site marking' }
    ]
  }
];

export const MILESTONES: readonly { id: string; label: string }[] = [
  { id: 'intro',     label: 'Introductory course completed' },
  { id: 'formative', label: 'Mentored formative portfolio complete' },
  { id: 'summative', label: 'Summative acquisition assessment passed' },
  { id: 'cognitive', label: 'Final cognitive assessment passed' }
];

export const COHORTS = ['CCM-1', 'CCM-2', 'PCCM-1', 'PCCM-2', 'PCCM-3'] as const;

export const LEVEL_LABELS = [
  'Not assessed',
  'Novice (direct supervision)',
  'Advancing (needs prompting)',
  'Competent (independent)',
  'Entrustable (can teach)',
] as const;

export const itemKey = (domainId: string, itemId: string): string => `${domainId}.${itemId}`;

export const clampLevel = (level: number): number => Math.min(4, Math.max(0, Math.trunc(level) || 0));

/** Effective proctored count: the manual entry or the live logbook count, whichever is higher. */
export function effScans(fellow: Pick<Fellow, 'scans' | 'logCounts'>, domainId: string): number {
  return Math.max(fellow.scans[domainId] || 0, fellow.logCounts[domainId] || 0);
}

/** A domain is signed off when every item is at 3 or higher and the scan target is met. */
export function domainSignedOff(fellow: Pick<Fellow, 'levels' | 'scans' | 'logCounts'>, domain: Domain): boolean {
  return domain.items.every((item) => (fellow.levels[itemKey(domain.id, item.id)] || 0) >= 3)
    && effScans(fellow, domain.id) >= domain.scanTarget;
}

export interface Stats {
  fellowCount: number;
  competentPct: number;
  scansLogged: number;
  signedOff: number;
  signOffTotal: number;
}

export function computeStats(fellows: readonly Fellow[]): Stats {
  let competent = 0;
  let cells = 0;
  let scansLogged = 0;
  let signedOff = 0;
  for (const fellow of fellows) {
    for (const domain of FRAMEWORK) {
      if (domainSignedOff(fellow, domain)) signedOff++;
      for (const item of domain.items) {
        cells++;
        if ((fellow.levels[itemKey(domain.id, item.id)] || 0) >= 3) competent++;
      }
      scansLogged += effScans(fellow, domain.id);
    }
  }
  return {
    fellowCount: fellows.length,
    competentPct: cells ? Math.round((100 * competent) / cells) : 0,
    scansLogged,
    signedOff,
    signOffTotal: fellows.length * FRAMEWORK.length,
  };
}

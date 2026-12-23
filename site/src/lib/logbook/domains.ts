import { modules } from '../modules.ts';

export interface LogDomain {
  id: string;
  name: string;
  shortName: string;
  scanTarget: number;
  views: readonly string[];
}

// Must mirror FRAMEWORK in ../registry/framework.ts and the Worker's VALID_DOMAINS.
export const domains: readonly LogDomain[] = [
  {
    id: 'echo', name: 'Basic Critical Care Echocardiography', shortName: 'Echo', scanTarget: 30,
    views: ['PLAX', 'PSAX', 'Apical 4C', 'Subcostal 4C', 'IVC long-axis'],
  },
  {
    id: 'lung', name: 'Lung & Pleural Ultrasound', shortName: 'Lung', scanTarget: 25,
    views: ['Anterior zones', 'Lateral zones', 'Posterolateral (PLAPS)', 'M-mode'],
  },
  {
    id: 'abd', name: 'Abdominal Ultrasound', shortName: 'Abdominal', scanTarget: 25,
    views: ['RUQ', 'LUQ', 'Pelvis / bladder', 'Kidneys'],
  },
  {
    id: 'vasc', name: 'Vascular Diagnostic Ultrasound', shortName: 'Vascular', scanTarget: 25,
    views: ['Common femoral compression', 'Popliteal compression', 'Pre-cannulation survey'],
  },
  {
    id: 'proc', name: 'Procedural Guidance', shortName: 'Procedural', scanTarget: 10,
    views: ['CVC — IJ', 'CVC — femoral', 'Arterial line', 'Peripheral IV', 'Thora/para site marking'],
  },
];

export function domainById(id: string | null | undefined): LogDomain | undefined {
  return domains.find((domain) => domain.id === id);
}

/** Curriculum module (display number) → logbook domain for its "Log a scan" link. */
export const moduleLogDomain: Readonly<Record<string, string>> = {
  '01': 'echo', '02': 'echo', '03': 'echo', '04': 'echo', '05': 'echo',
  '06': 'lung', '07': 'abd', '08': 'vasc',
};

export interface LogbookHints {
  domain: string | null;
  /** Module stem the learner came from, for a return link. */
  from: { stem: string; number: string; title: string } | null;
}

/**
 * Reads the optional `?domain=` and `?from=` hints. Both are allowlisted, so any other value
 * (or any other parameter) is ignored. The hints only preselect UI; they never carry identity.
 */
export function parseHints(search: string): LogbookHints {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return { domain: null, from: null };
  }
  const domain = params.get('domain');
  const fromStem = params.get('from');
  const from = modules.find((module) => module.stem === fromStem);
  return {
    domain: domainById(domain) ? domain : null,
    from: from ? { stem: from.stem, number: from.number, title: from.title } : null,
  };
}

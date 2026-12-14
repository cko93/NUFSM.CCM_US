import { decodeHtml, readText, repository } from './pilot-source.mjs';

const rowIds = {
  'Normal apical four-chamber': 'm01-apical-four-chamber',
  'Normal apical five-chamber': 'm01-apical-five-chamber',
  'Normal aortic valve (PSAX)': 'm01-psax-aortic-valve',
  'Normal mitral valve (PSAX)': 'm01-psax-mitral-valve',
  'Normal PLAX': 'm01-plax',
  'Normal PSAX (papillary muscle level)': 'm01-psax-papillary-muscle',
  'Normal subcostal view': 'm01-subcostal',
  'IVC emptying into the right atrium (subcostal)': 'm01-subcostal-ivc',
};

// Match filenames to authored credit rows explicitly. Similar teaching labels can
// refer to different clips. A null row means no confirmed source entry.
const mediaRows = {
  '01': {
    'Normal Parasternal Long Axis (PLAX) View.gif': ['plax'],
    'apical+4+normal.gif': ['apical-four-chamber'],
    'normal subcostal view.gif': ['subcostal'],
  },
  '02': {
    'Abnormal EPSS M-mode.png': ['epss', 'Abnormal EPSS M-mode'],
    'Normal Parasternal Short Axis View.gif': ['normal-psax', null, 'Normal parasternal short axis'],
    'hyperdynamic short axis.gif': ['hyperdynamic', 'Hyperdynamic LV (short axis)'],
    'moderately reduced EF short axis.gif': ['moderate-psax', 'Moderately reduced EF (short axis)'],
    'moderately reduced EF apical 4 chamber.gif': ['moderate-a4c', 'Moderately reduced EF (apical 4-chamber)'],
    'Reduced Ejection Fraction (Parasternal Long Axis View).gif': ['reduced-plax', 'Reduced ejection fraction (PLAX)'],
    'Decreased EF (Parasternal Short).gif': ['decreased-psax', 'Decreased EF (parasternal short axis)'],
    'Severe Depressed LV A4c.gif': ['severe-a4c', 'Severely depressed LV (A4C)'],
    'coronary perfusion territories PSAX.png': ['coronary-territories', null, 'Coronary perfusion territories on PSAX'],
    'anterior wall hypokinesia short axis.gif': ['anterior-wall', 'Anterior wall hypokinesia (short axis)'],
    'Inferior and Lateral wall kypokinesis Psx - Case 1 Hypotension after STEMI.gif': ['inferior-lateral', 'Inferior and lateral wall hypokinesis, PSX — Case 1'],
    'Lateral wall dyskinesia Psx - Case 3 Chest pain and new ECG changes.gif': ['case-3', 'Lateral wall dyskinesia, PSX — Case 3'],
    'Septal Dyskinesis (Subcostal View).gif': ['septal-dyskinesis', null, 'Septal dyskinesis (subcostal view)'],
    'Takotsubo Cardiomyopathy on Apical Two Chamber View.gif': ['takotsubo', 'Takotsubo cardiomyopathy (apical two-chamber)'],
    'Severe Depressed LV A4c - Case 2 Undifferentiated hypotension in the ICU.gif': ['case-2-a4c', 'Severely depressed LV, apical 4-chamber — Case 2'],
    'Severe Depressed LV Psx - Case 2 Undifferentiated hypotension in the ICU.gif': ['case-2-psax', 'Severely depressed LV, PSX — Case 2'],
    'plethoric IVC - Case 2 Undifferentiated hypotension in the ICU.gif': ['case-2-ivc', 'Plethoric IVC — Case 2'],
    'Case 4 Young patient with viral prodrome and shock.gif': ['case-4', 'Severely reduced EF with pericardial effusion — Case 4'],
    'Biventricular Failure (apical 4 chamber).gif': ['biventricular', 'Biventricular failure (apical 4-chamber)'],
    'New Onset Cardiomyopathy with Reduced Ejection Fraction (PLAX).gif': ['new-cardiomyopathy', 'New onset cardiomyopathy with reduced EF (PLAX)'],
    'sepsis-mediated cardiomyopathy.gif': ['sepsis', 'Sepsis-mediated cardiomyopathy'],
  },
  '03': {
    'RV-focused A4C normal.gif': ['rv-focused-a4c', 'RV-focused A4C normal'],
    'RV Failure.gif': ['rv-failure', 'RV failure'],
    'A4C - Case 2 Submassive PE — how sick is this RV.gif': ['case-2-a4c', 'RV dilation, apical 4-chamber — Case 2 (submassive PE)'],
    'Septal Flattening in Saddle Pulmonary Embolism.gif': ['saddle-pe', 'Septal flattening in saddle pulmonary embolism'],
    'PSX - M3 Case 3 ARDS acute cor pulmonale — D-sign.gif': ['case-3-psax', 'Acute cor pulmonale in ARDS — D-sign (PSAX) — Case 3'],
    'McConnell Sign with RV Enlargement.gif': ['mcconnell', "McConnell's sign with RV enlargement"],
    'A4C - M3 Case 1 Massive PE — McConnell sign and clot in transit.gif': ['case-1-a4c', "Massive PE — McConnell's sign & clot in transit (A4C) — Case 1"],
    'TAPSE cursor alignment A4C.gif': ['tapse', 'TAPSE cursor alignment A4C'],
    'RV volume overload PSX.gif': ['volume-overload', 'RV volume overload PSX — Cases 1 & 3'],
    'PSX D sign - Case 2 Submassive PE — how sick is this RV.gif': ['case-2-psax', 'D-sign, PSX — Case 2 (submassive PE)'],
    'A4C McConnell sign RV infarct.gif': ['case-4', "McConnell's sign — RV infarct (A4C) — Case 4"],
  },
  '04': {
    'Subcostal - M4 Case 1 Tamponade — RV diastolic and RA systolic collapse.gif': ['case-1', 'Tamponade — RV diastolic & RA systolic collapse (subcostal) — Case 1'],
    'PSLX pericardial effusion.gif': ['effusion-plax', 'Pericardial effusion (PLAX)'],
    'Cardiac Tamponade Apical Four.gif': ['tamponade-a4c', 'Cardiac tamponade (apical 4-chamber)'],
    'epicardial-fat-pad-plax.jpg': ['fat-pad', 'Epicardial fat pad, annotated PLAX still'],
    'M4 Case 6 Small posterior effusion — normal LV.gif': ['case-6', 'Small posterior effusion — normal LV — Case 6'],
    'Chronic+Pericardial+Effusion.gif': ['chronic', 'Chronic pericardial effusion'],
    'loculated pericardial effusion.gif': ['loculated', 'Loculated pericardial effusion'],
    'Cardiac Tamponade (Parasternal Short-Axis View).gif': ['tamponade-psax', 'Cardiac tamponade (PSAX)'],
    'Mitral inflow — pulsed wave Doppler.avif': ['mitral-inflow', 'Mitral inflow — pulsed wave Doppler'],
    'M4 Case 2 Large effusion without tamponade.gif': ['case-2', 'Large pericardial effusion without tamponade — Case 2'],
    'Subcostal - M4 Case 3 Moderate effusion — right chamber collapse.gif': ['case-3', 'Moderate effusion — right chamber collapse (subcostal) — Case 3'],
    'Subcostal - M4 Case 4 Small-moderate posterior effusion — no tamponade.gif': ['case-4', 'Small–moderate posterior effusion — no tamponade (subcostal) — Case 4'],
    'Subcostal - M4 Case 5 Traumatic hemopericardium — RV collapse.gif': ['case-5', 'Traumatic hemopericardium — RV collapse (subcostal) — Case 5'],
  },
  '05': {
    'Inferior Vena Cava Emptyting into Right Atrium.gif': ['normal-ivc', 'Normal IVC entering the right atrium'],
    'Inferior Vena Cava in Hypovolemia (Transverse).gif': ['collapsed-ivc', 'Collapsed IVC in hypovolemia (transverse)'],
    'Plethoric Inferior Vena Cava.gif': ['plethoric-ivc', 'Plethoric IVC'],
    'M5 Case 1 Small collapsible IVC — hypovolemia.gif': ['case-1', 'Small collapsible IVC — hypovolemia — Case 1'],
    'M5 Case 2 Plethoric IVC — venous congestion.gif': ['case-2', 'Plethoric IVC — venous congestion — Case 2'],
    'M5 Case 3 Enlarged IVC — low distensibility ventilated.gif': ['case-3', 'Enlarged IVC — low distensibility, ventilated — Case 3'],
    'M5 Case 4 Plethoric IVC — cardiogenic shock.gif': ['case-4-ivc', 'Plethoric IVC — cardiogenic shock — Case 4'],
    'Case 4 Young patient with viral prodrome and shock.gif': ['case-4-lv', 'Globally hypokinetic LV, severely reduced EF — Case 4 *(myocarditis clip reused from Module 2)*'],
    'vexus-hepatic.svg': ['vexus-waveforms', 'Hepatic, portal, and intrarenal VExUS waveform illustrations'],
    'vexus-portal.svg': ['vexus-waveforms', 'Hepatic, portal, and intrarenal VExUS waveform illustrations'],
    'vexus-intrarenal.svg': ['vexus-waveforms', 'Hepatic, portal, and intrarenal VExUS waveform illustrations'],
  },
  '06': {
    'A - Lines - Normal Lung.gif': ['a-lines', 'A-lines — normal lung'],
    'Normal Lung Sliding.gif': ['lung-sliding', 'Normal lung sliding'],
    'B-Lines - Pulmonary Edema.gif': ['b-lines', 'B-lines — pulmonary edema'],
    'air bronchograms pneumonia.gif': ['air-bronchograms', 'Air bronchograms — pneumonia'],
    'pleural effusion.gif': ['pleural-effusion', 'Pleural effusion'],
    'M6 Case 1 Bilateral confluent B-lines — pulmonary edema.gif': ['case-1', 'Bilateral confluent B-lines — pulmonary edema — Case 1'],
    'M6 Case 2 Absent lung sliding — barcode sign M-mode.gif': ['case-2', 'Absent lung sliding — barcode sign (M-mode) — Case 2'],
    'M6 Case 3 Lung point — pneumothorax.gif': ['case-3', 'Lung point — pneumothorax — Case 3'],
  },
  '07': {
    'M7 Case 1 Positive FAST — Morison pouch.gif': ['case-1-ruq', "Positive FAST — free fluid in Morison's pouch — Case 1"],
    'M7 Case 1 Positive FAST — splenorenal.gif': ['case-1-luq', 'Positive FAST — splenorenal free fluid — Case 1'],
    'M7 Case 1 Positive FAST — pelvis.gif': ['case-1-pelvis', 'Positive FAST — pelvic free fluid — Case 1'],
    'M7 Case 2 Pyonephrosis — hydronephrosis with debris.gif': ['case-2', 'Pyonephrosis — hydronephrosis with debris — Case 2'],
    'M7 Case 3 Distended bladder — urinary retention.gif': ['case-3', 'Distended bladder — urinary retention — Case 3'],
    'M7 Case 4 Ruptured ectopic — pelvic free fluid.gif': ['case-4-pelvis', 'Ruptured ectopic — pelvic free fluid — Case 4'],
    'M7 Case 4 Ruptured ectopic — RUQ free fluid.gif': ['case-4-ruq', 'Ruptured ectopic — RUQ free fluid — Case 4'],
  },
  '08': {
    'M8 Case 1 Non-compressible CFV — echogenic thrombus.gif': ['case-1', 'Non-compressible CFV — echogenic thrombus — Case 1'],
    'M8 Case 2 Non-compressible CFV — proximal DVT.gif': ['case-2-cfv', 'Non-compressible CFV — proximal DVT — Case 2'],
    'M8 Case 2 Non-compressible popliteal — occlusive DVT.gif': ['case-2-popliteal', 'Non-compressible popliteal — occlusive DVT — Case 2'],
    'M8 Case 3 Partially compressible CFV — catheter-associated DVT.gif': ['case-3', 'Partially compressible CFV — catheter-associated DVT — Case 3'],
  },
  '09': {
    'Septal Dyskinesis (Subcostal View).gif': ['septal-dyskinesis', 'Septal dyskinesis (subcostal view)'],
    'Ventricular Fibrillation.gif': ['case-2', 'Ventricular fibrillation'],
    'M9 Case 1 Biventricular failure — plethoric IVC.gif': ['case-1', 'Biventricular failure — plethoric IVC — Case 1'],
    'M9 Case 3 Decompensated HF — dilated LV and RV.gif': ['case-3', 'Decompensated HF — dilated LV & RV — Case 3'],
    'M9 Case 4 Pericardial effusion with RV pressure overload.gif': ['case-4', 'Pericardial effusion with RV pressure overload — Case 4'],
  },
};

export function mediaCredit(number, file) {
  for (const section of new Set([number, ...Object.keys(mediaRows)])) {
    const row = mediaRows[section]?.[file];
    if (row) return `m${section}-${row[0]}`;
  }
}

function creditSection(source, number) {
  const section = new RegExp(`^### Module ${number} —[^\\n]*\\n([\\s\\S]*?)(?=^### Module |^## |(?![\\s\\S]))`, 'm').exec(source)?.[1];
  if (!section) throw new Error(`credits.qmd: cannot find Module ${number}.`);
  return section;
}

function readRow(section, title, number) {
  const rows = section.split('\n').filter((line) => line.startsWith(`| ${title} |`));
  const [, , contributor, source] = rows[0]?.split('|').map((cell) => cell.trim()) ?? [];
  const link = /\[([^\]]+)\]\((https:\/\/[^)]+)\)/.exec(source ?? '');
  if (rows.length !== 1 || !contributor || (!link && source !== '—')) {
    throw new Error(`credits.qmd: invalid M${number} credit row for ${title}.`);
  }
  return {
    title: title.replace(/\*([^*]+)\*/g, '$1'),
    contributor: contributor === '\\*' ? 'Contributor pending' : decodeHtml(contributor),
    sourceLabel: link?.[1],
    sourceUrl: link?.[2],
  };
}

export async function moduleCredits() {
  const source = await readText(new URL('credits.qmd', repository));
  const section = creditSection(source, 1);

  const credits = {};
  for (const [title, id] of Object.entries(rowIds)) {
    credits[id] = readRow(section, title, '01');
  }

  credits['m01-plax-landmarks'] = {
    title: 'PLAX landmark schematic',
    contributor: 'Original curriculum artwork created with Codex (2026-09-14)',
    sourceLabel: 'ASE comprehensive TTE guideline (anatomical reference)',
    sourceUrl: /\[ASE comprehensive TTE guideline\]\((https:\/\/[^)]+)\)/.exec(section)?.[1],
  };
  if (!credits['m01-plax-landmarks'].sourceUrl) throw new Error('credits.qmd: missing the PLAX schematic reference.');
  credits['m01-rv-inflow'] = { title: 'Normal PLAX RV inflow view', contributor: 'Contributor pending' };
  const lungSection = creditSection(source, 6);
  credits['m06-lung-survey'] = {
    title: 'Lung survey map',
    contributor: 'Original curriculum artwork created with Codex (2026-09-14)',
    sourceLabel: 'Original BLUE-point paper (anatomical reference)',
    sourceUrl: /\[original BLUE-point paper\]\((https:\/\/[^)]+)\)/.exec(lungSection)?.[1],
  };
  if (!credits['m06-lung-survey'].sourceUrl) throw new Error('credits.qmd: missing the lung survey map reference.');
  for (const [number, files] of Object.entries(mediaRows).slice(1)) {
    const section = creditSection(source, Number(number));
    for (const [slug, title, pendingTitle] of Object.values(files)) {
      const id = `m${number}-${slug}`;
      credits[id] ??= title ? readRow(section, title, number)
        : { title: pendingTitle, contributor: 'Contributor pending' };
    }
  }
  return credits;
}

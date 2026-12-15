export const moduleGroups = [
  {
    id: 'cardiac-foundations',
    title: 'Cardiac foundations',
    modules: [
      { number: '01', stem: '01-windows', title: 'Windows & Image Acquisition', prompt: 'How do you obtain the core cardiac views?' },
      { number: '02', stem: '02-lv', title: 'Left Ventricular Function', prompt: 'How well is the left ventricle contracting?' },
      { number: '03', stem: '03-rv', title: 'Right Ventricular Function', prompt: 'Is the right ventricle enlarged or dysfunctional?' },
      { number: '04', stem: '04-pericardium', title: 'Pericardium', prompt: 'Is there a pericardial effusion, and is it affecting filling?' },
      { number: '05', stem: '05-ivc', title: 'IVC & Volume Status', prompt: 'What can the IVC and venous Doppler tell you about congestion?' },
    ],
  },
  {
    id: 'lung-abdominal-vascular',
    title: 'Lung, abdominal, and vascular ultrasound',
    modules: [
      { number: '06', stem: '08-lung', title: 'Lung Ultrasound', prompt: 'Which lung findings help narrow the cause of respiratory failure?' },
      { number: '07', stem: '09-abdominal', title: 'Abdominal Ultrasound', prompt: 'Where should you look for free fluid in the abdomen?' },
      { number: '08', stem: '10-dvt', title: 'Vascular / DVT', prompt: 'How can venous compression help assess suspected DVT?' },
    ],
  },
  {
    id: 'integration',
    title: 'Integration',
    modules: [
      { number: '09', stem: '06-integration', title: 'Shock & Arrest Integration', prompt: 'How do you integrate ultrasound findings in shock or cardiac arrest?' },
    ],
  },
];

export const modules = moduleGroups.flatMap((group) => group.modules);

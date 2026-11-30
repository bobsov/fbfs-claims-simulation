import { Claim, ClaimLine, Claimant, Employee, StoreData } from './types';

const line = (
  claimNumber: string,
  lineNumber: string,
  coverage: string,
  vehicle: string,
  lineOwner: string,
  status: ClaimLine['status'] = 'Open',
  coverageCode?: string,
): ClaimLine => ({ id: `${claimNumber}-L${lineNumber}`, lineNumber, coverage, coverageCode, vehicle, status, lineOwner });

const person = (claimNumber: string, name: string, roles: string[], lines: ClaimLine[], extra: Partial<Claimant> = {}): Claimant => ({
  id: `${claimNumber}-${name.replace(/[^A-Z]/gi, '').toUpperCase()}`,
  name,
  roles,
  orgType: 'Person',
  lines,
  ...extra,
});

export const employees: Employee[] = [
  { id: 'E100', name: 'Terry Burkle', team: 'Commercial Auto Claims - SBHD' },
  { id: 'E101', name: 'Jenny Miner', team: 'Personal Auto Physical Damage' },
  { id: 'E102', name: 'Nicole Howard', team: 'Med Pay / PIP' },
  { id: 'E103', name: 'Mike Kiser', team: 'Med Pay / PIP' },
  { id: 'E104', name: 'Work Group-Exception Queue-Work Comp', team: 'Workers Compensation', isQueue: true },
  { id: 'E120', name: 'Work Group-Subrogation', team: 'Subrogation & Recovery', isQueue: true },
  { id: 'E105', name: 'Katie Waters', team: 'Workers Compensation' },
  { id: 'E106', name: 'Bailey Pease', team: 'Claims Intake' },
  { id: 'E107', name: 'Anthony Rosazza', team: 'Claims Intake' },
  { id: 'E108', name: 'Mailroom Indexing', team: 'Document Services', isQueue: true },
];

const C1 = 'A684174C00';
const C2 = 'A520566P00';
const C3 = 'A868838W00';
const C4 = 'A513004P00';
const C5 = 'A512364P00';

export const claims: Claim[] = [
  {
    claimNumber: C1,
    policyNumber: 'CPP000050115',
    insured: 'NATSUYO BISKING',
    dateOfLoss: '10/14/2026',
    dateReported: '10/15/2026',
    owner: 'Terry Burkle',
    claimType: 'Auto-Commercial',
    lineOfBusiness: 'Commercial Auto',
    reasonForCall: 'Collision',
    company: 'Farm Bureau Property & Casualty Insurance Company',
    status: 'Open',
    complexity: 'Medium',
    claimSourceType: 'Call Center',
    reportedBy: 'Insured',
    reportedTo: 'Bailey Pease',
    lossDescription: 'Company F150 rear-ended insured Ford Escape at a stop light in Ord, NE. Certified letter sent to insured requesting signed statement.',
    claimants: [
      person(C1, 'MISHAEL BRANNEN', ['Claimant', 'Driver'], [line(C1, '02', 'Auto Medical Payments - (114)', '2013 Ford F150', 'Terry Burkle', 'Open', '114')]),
      {
        ...person(C1, 'NATSUYO BISKING', ['Owner', 'Claimant', 'First Named Insured'], [line(C1, '04', 'Collision - (170)', '2017 FORD ESCAPE SE 4634', 'Terry Burkle', 'Open', '170')]),
        orgType: 'Business',
        address: '2707 L ST, ORD, Nebraska 68862-1275',
      },
      person(C1, 'PENELOPE CARABINE', ['Claimant', 'Passenger'], [line(C1, '03', 'Auto Medical Payments - (114)', '2017 FORD ESCAPE SE 4634', 'Terry Burkle', 'Open', '114')]),
      person(C1, 'SUE BUITRAGO', ['Claimant', 'Passenger'], [line(C1, '01', 'Auto Medical Payments - (114)', '2013 Ford F150', 'Terry Burkle', 'Open', '114')]),
    ],
  },
  {
    claimNumber: C2,
    policyNumber: '7975351',
    insured: 'SHERRA BROGNA',
    dateOfLoss: '07/15/2026',
    dateReported: '07/16/2026',
    owner: 'Jenny Miner',
    claimType: 'Auto-Property',
    lineOfBusiness: 'Auto-Property',
    reasonForCall: 'Collision',
    company: 'Farm Bureau Property & Casualty Insurance Company',
    status: 'Open',
    complexity: 'Medium',
    claimSourceType: 'Call Center',
    reportedBy: 'Insured',
    reportedTo: 'Anthony Rosazza',
    lossDescription: 'V2 hit V1. V1 (2012 Dodge Durango) declared a total loss. Title requested from insured for salvage. Will need Spanish interpreter.',
    claimants: [
      person(C2, 'ABDUL-SAME BROGNA', ['Claimant', 'Passenger'], [line(C2, '04', 'Personal Injury Protection - (Per Person)', '2012 Dodge DURANGO 8363', 'Jenny Miner')]),
      person(C2, 'MERLINE BUCKHANAN', ['Claimant', 'Passenger'], [line(C2, '08', 'Personal Injury Protection - (Per Person)', '2012 Dodge DURANGO 8363', 'Jenny Miner')]),
      person(C2, 'NOEMIE BROGNA', ['Claimant', 'Passenger'], [line(C2, '07', 'Personal Injury Protection - (Per Person)', '2012 Dodge DURANGO 8363', 'Jenny Miner')]),
      person(C2, 'PHILLIPA BUCKHANAN', ['Claimant', 'Passenger'], [line(C2, '06', 'Personal Injury Protection - (Per Person)', '2012 Dodge DURANGO 8363', 'Jenny Miner')]),
      {
        ...person(C2, 'SHERRA BROGNA', ['Owner', 'Claimant', 'Driver', 'First Named Insured'], [
          line(C2, '01', 'Collision', '2012 Dodge DURANGO 8363', 'Jenny Miner'),
          line(C2, '02', 'Auto Rental Reimbursement', '2012 Dodge DURANGO 8363', 'Jenny Miner'),
          line(C2, '05', 'Personal Injury Protection - (Per Person)', '2012 Dodge DURANGO 8363', 'Jenny Miner'),
        ]),
        address: '631 N NEW YORK AVE, LIBERAL, Kansas 67901',
      },
    ],
  },
  {
    claimNumber: C3,
    policyNumber: 'AMW600251204',
    insured: 'BALSAM ALLMON',
    dateOfLoss: '02/06/2023',
    dateReported: '02/08/2023',
    owner: 'Work Group-Exception Queue-Work Comp',
    claimType: 'Workers Compensation',
    lineOfBusiness: 'Workers Compensation',
    reasonForCall: 'Injury',
    company: 'Western Agricultural Insurance Company',
    status: 'Open',
    complexity: 'Medium',
    claimSourceType: 'Call Center',
    reportedBy: 'Agent',
    reportedTo: 'Katie Waters',
    lossDescription: 'Per FROI - employee slipped stepping down from a loading dock and injured right knee. Ongoing orthopedic treatment.',
    claimants: [
      person(C3, 'VINATA COREN', ['Claimant', 'Injured Worker'], [line(C3, '01', 'Work Comp - Medical - (WC)', '', 'Work Group-Exception Queue-Work Comp')], { gender: 'Female' }),
    ],
  },
  {
    claimNumber: C4,
    policyNumber: '7686956',
    insured: 'OSANA BRIGMOND',
    dateOfLoss: '06/06/2026',
    dateReported: '06/08/2026',
    owner: 'Nicole Howard',
    claimType: 'Auto-Property',
    lineOfBusiness: 'Auto-Property',
    reasonForCall: 'Collision',
    company: 'Farm Bureau Property & Casualty Insurance Company',
    status: 'Open',
    complexity: 'High',
    claimSourceType: 'Homefield',
    reportedBy: 'Agent',
    reportedTo: 'Bailey Pease',
    lossDescription: 'V1 rolled while avoiding V2 near Hays, KS. Passenger NEELOFAR BUCKLEY transported by Ellis County EMS from Hays Medical Center to Wesley Medical Center.',
    claimants: [
      person(C4, 'ABDUL-SAME BELFIORE', ['Claimant', 'Passenger'], [line(C4, '06', 'Personal Injury Protection - (Per Person)', '2010 Ford TAURUS 2832', 'Nicole Howard')]),
      person(C4, 'NEELOFAR BUCKLEY', ['Claimant', 'Passenger'], [line(C4, '04', 'Personal Injury Protection - (Per Person)', '2010 Ford TAURUS 2832', 'Nicole Howard')], {
        gender: 'Male',
        dateOfBirth: '02/26/2000',
        address: 'Natoma, KS 67651',
      }),
      person(C4, 'OSANA BRIGMOND', ['Owner', 'Claimant', 'Driver', 'First Named Insured'], [
        line(C4, '01', 'Collision', '2010 Ford TAURUS 2832', 'Nicole Howard'),
        line(C4, '03', 'Personal Injury Protection - (Per Person)', '2010 Ford TAURUS 2832', 'Nicole Howard'),
      ]),
      person(C4, 'SHERRA BUCKLEY', ['Claimant', 'Passenger'], [line(C4, '05', 'Personal Injury Protection - (Per Person)', '2010 Ford TAURUS 2832', 'Nicole Howard')]),
      person(C4, 'SITARA BEVINGTON', ['Claimant', 'Third Party Owner'], [line(C4, '02', 'Property Damage', '2016 Chevrolet Equinox', 'Nicole Howard')]),
    ],
  },
  {
    claimNumber: C5,
    policyNumber: '8069020',
    insured: 'SOFIYA BONUS',
    dateOfLoss: '07/22/2026',
    dateReported: '07/22/2026',
    owner: 'Mike Kiser',
    claimType: 'Auto-Property',
    lineOfBusiness: 'Auto-Property',
    reasonForCall: 'Collision',
    company: 'Farm Bureau Property & Casualty Insurance Company',
    status: 'Open',
    complexity: 'Medium',
    claimSourceType: 'Homefield',
    reportedBy: 'Agent',
    reportedTo: 'Bailey Pease',
    lossDescription: 'V1 left the roadway near Easton, KS and struck a tree; driver fell asleep driving home from work. Agent unsure who was in the vehicle; multiple occupants injured.',
    claimants: [
      person(C5, 'ANOOP BONUS', ['Claimant', 'Driver'], [line(C5, '07', 'Personal Injury Protection - (Per Person)', '2013 Dodge GRAND CARAVAN 5703', 'Mike Kiser')]),
      person(C5, 'MARVETTE BONUS', ['Claimant', 'Passenger'], [line(C5, '05', 'Personal Injury Protection - (Per Person)', '2013 Dodge GRAND CARAVAN 5703', 'Mike Kiser')]),
      person(C5, 'POLA BONUS', ['Claimant', 'Passenger', 'Minor'], [line(C5, '04', 'Personal Injury Protection - (Per Person)', '2013 Dodge GRAND CARAVAN 5703', 'Mike Kiser', 'Closed')], {
        dateOfBirth: '01/02/2026',
        address: 'McLouth, KS 66054',
      }),
      person(C5, 'SOFIYA BONUS', ['Owner', 'First Named Insured'], [line(C5, '01', 'Collision', '2013 Dodge GRAND CARAVAN 5703', 'Mike Kiser')]),
    ],
  },
];

export const buildSeed = (): StoreData => ({
  claims: JSON.parse(JSON.stringify(claims)) as Claim[],
  employees: [...employees],
  fileNotes: [],
  tasks: [],
  notifications: [],
  audit: [],
});

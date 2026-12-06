// Everyone in the seeded demo world: the public demo accounts plus fictional
// background workers and businesses so dashboards look alive.
// All organisation names are fictional and marked "(sample)".
import { DEMO_ACCOUNTS } from '../src/config/demo-accounts';

export interface SeedBusiness {
  kind: 'recycler' | 'refurbisher' | 'repairer';
  org_name: string;
  cpcb_reg_no: string | null;
  status: 'pending' | 'approved' | 'rejected';
  accepts_batteries: boolean;
  is_fallback: boolean;
}

export interface SeedPerson {
  email: string;
  role: 'worker' | 'recycler' | 'repairer' | 'officer' | 'auditor';
  display_name: string;
  home_ward: string | null;
  lang: string;
  is_demo: boolean;
  business?: SeedBusiness;
}

const demo = (role: string) => DEMO_ACCOUNTS.find((a) => a.role === role)!;

export const SEED_PEOPLE: SeedPerson[] = [
  // ---------------------------------------------------------------- public demo accounts
  { email: demo('worker').email, role: 'worker', display_name: demo('worker').displayName,
    home_ward: 'seelampur', lang: 'hi', is_demo: true },
  { email: demo('recycler').email, role: 'recycler', display_name: demo('recycler').displayName,
    home_ward: 'shastri_park', lang: 'en', is_demo: true,
    business: { kind: 'recycler', org_name: 'Yamuna Green Recyclers (demo)', cpcb_reg_no: 'CPCB-EWM-DEMO-0001',
      status: 'approved', accepts_batteries: true, is_fallback: false } },
  { email: demo('repairer').email, role: 'repairer', display_name: demo('repairer').displayName,
    home_ward: 'chandni_chowk', lang: 'hi', is_demo: true,
    business: { kind: 'repairer', org_name: 'Fix-It Mobile Clinic (demo)', cpcb_reg_no: null,
      status: 'approved', accepts_batteries: false, is_fallback: false } },
  { email: demo('officer').email, role: 'officer', display_name: demo('officer').displayName,
    home_ward: null, lang: 'en', is_demo: true },
  { email: demo('auditor').email, role: 'auditor', display_name: demo('auditor').displayName,
    home_ward: null, lang: 'en', is_demo: true },

  // ---------------------------------------------------------------- background workers (fictional)
  ...([
    ['Imran', 'seelampur'], ['Sunita', 'seelampur'], ['Raju', 'jafrabad'], ['Farida', 'mustafabad'],
    ['Mohan', 'mustafabad'], ['Rekha', 'shastri_park'], ['Asif', 'welcome'], ['Kamla', 'krishna_nagar'],
    ['Deepak', 'chandni_chowk'], ['Nasreen', 'nehru_place'], ['Vijay', 'jafrabad'],
  ] as const).map(([name, ward], i): SeedPerson => ({
    email: `worker${String(i + 1).padStart(2, '0')}@seed.dhatu.test`,
    role: 'worker', display_name: `${name} (sample)`, home_ward: ward, lang: 'hi', is_demo: false,
  })),

  // ---------------------------------------------------------------- background businesses (fictional)
  { email: 'recycler01@seed.dhatu.test', role: 'recycler', display_name: 'Delhi E-Cycle Works (sample)',
    home_ward: 'krishna_nagar', lang: 'en', is_demo: false,
    business: { kind: 'recycler', org_name: 'Delhi E-Cycle Works (sample)', cpcb_reg_no: 'CPCB-EWM-SAMPLE-0101',
      status: 'approved', accepts_batteries: false, is_fallback: false } },
  { email: 'recycler02@seed.dhatu.test', role: 'recycler', display_name: 'Indraprastha Battery Recovery (sample)',
    home_ward: 'mustafabad', lang: 'en', is_demo: false,
    business: { kind: 'recycler', org_name: 'Indraprastha Battery Recovery (sample)', cpcb_reg_no: 'CPCB-EWM-SAMPLE-0102',
      status: 'approved', accepts_batteries: true, is_fallback: false } },
  { email: 'recycler03@seed.dhatu.test', role: 'recycler', display_name: 'Metro Fallback Aggregators (sample)',
    home_ward: 'welcome', lang: 'en', is_demo: false,
    business: { kind: 'recycler', org_name: 'Metro Fallback Aggregators (sample)', cpcb_reg_no: 'CPCB-EWM-SAMPLE-0103',
      status: 'approved', accepts_batteries: true, is_fallback: true } },
  { email: 'recycler04@seed.dhatu.test', role: 'recycler', display_name: 'New Applicant Recyclers (sample)',
    home_ward: 'jafrabad', lang: 'en', is_demo: false,
    business: { kind: 'recycler', org_name: 'New Applicant Recyclers (sample)', cpcb_reg_no: 'CPCB-EWM-SAMPLE-0104',
      status: 'pending', accepts_batteries: false, is_fallback: false } },
  { email: 'refurb01@seed.dhatu.test', role: 'recycler', display_name: 'ReNew Phones Refurb (sample)',
    home_ward: 'chandni_chowk', lang: 'en', is_demo: false,
    business: { kind: 'refurbisher', org_name: 'ReNew Phones Refurb (sample)', cpcb_reg_no: null,
      status: 'approved', accepts_batteries: false, is_fallback: false } },
  { email: 'repairer01@seed.dhatu.test', role: 'repairer', display_name: 'Lane 4 Repair Hub (sample)',
    home_ward: 'seelampur', lang: 'hi', is_demo: false,
    business: { kind: 'repairer', org_name: 'Lane 4 Repair Hub (sample)', cpcb_reg_no: null,
      status: 'pending', accepts_batteries: false, is_fallback: false } },
];

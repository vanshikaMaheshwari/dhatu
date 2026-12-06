// Public demo accounts, one per role. Shown as one-tap buttons on the login
// screen. Their data resets on every login (reset_demo_data()).
// These are deliberately public: do not reuse the password anywhere real.

export type DemoRole = 'worker' | 'recycler' | 'repairer' | 'officer' | 'auditor';

export interface DemoAccount {
  role: DemoRole;
  email: string;
  displayName: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  { role: 'worker', email: 'worker.demo@dhatu.test', displayName: 'Salma (demo worker)' },
  { role: 'recycler', email: 'recycler.demo@dhatu.test', displayName: 'Yamuna Green Recyclers (demo)' },
  { role: 'repairer', email: 'repairer.demo@dhatu.test', displayName: 'Fix-It Mobile Clinic (demo)' },
  { role: 'officer', email: 'officer.demo@dhatu.test', displayName: 'City officer (demo)' },
  { role: 'auditor', email: 'auditor.demo@dhatu.test', displayName: 'Auditor (demo)' },
];

export const DEFAULT_DEMO_PASSWORD = 'dhatu-demo-2026';

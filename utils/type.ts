export type JobStatus =
  | 'saved'
  | 'applied'
  | 'interview'
  | 'rejected'
  | 'offer'
  | 'ghosted';

export type JobChannel = 'portal' | 'referral' | 'cold_email';

export interface Job {
  id: string;
  company: string;
  role: string;
  link: string;
  location: string;
  source: string; // site it came from: linkedin, naukri, wellfound...
  channel: JobChannel;
  status: JobStatus;
  dateSaved: string; // ISO date
  dateApplied: string | null;
  lastEmailDate: string | null;
  notes: string;
}
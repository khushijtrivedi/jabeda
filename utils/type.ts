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
  source: string;
  channel: JobChannel;
  status: JobStatus;
  dateSaved: string; // ISO date
  dateApplied: string | null;
  lastEmailDate: string | null;
  notes: string;
  workMode?: string;
}
export interface JobEmail {
  id: string;
  from: string;
  to?: string;
  sent?: boolean;
  subject: string;
  date: string;
  snippet: string;
}
export type ScrapedJob = Pick<Job, 'company' | 'role' | 'location' | 'link' | 'source'>;
export interface SavedRow {
  row: number;
  company: string;
  role: string;
  source: string;
  channel: string;
  status: string;
  dateSaved: string;
  dateApplied: string;
  lastEmailDate: string;
  workMode: string;
}
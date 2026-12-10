// Firestore data for MeetSnap (schema in SPEC.md, shared with the Android app).
// Writes are fire-and-forget: the persistent cache keeps them while offline and syncs later.
import { collection, doc, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, deleteDoc, writeBatch, where, orderBy, limit } from 'firebase/firestore';
import { db } from './firebase';

export type Score = 'hot' | 'warm' | 'cold';
export type Source = 'on_device' | 'in_cloud';

export interface Contact {
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  website: string;
  location: string;
}
export interface LeadNote {
  transcript: string;
  summary: string;
  needs: string[];
  budget: string;
  timeline: string;
  authority: string;
  nextStep: string;
  products: string[];
}
export interface Research {
  about: string;
  industry: string;
  sizeGuess: string;
  talkingPoints: string[];
}
export interface EmailDraft {
  subject: string;
  body: string;
}
export interface Lead {
  id: string;
  ownerUid: string;
  ownerName: string;
  event: string;
  createdAt: number;
  updatedAt: number;
  contact: Contact;
  cardThumb: string;
  note: LeadNote;
  score: Score;
  scoreReason: string;
  research: Research | null;
  email: EmailDraft | null;
  cloudStatus: 'pending' | 'done' | 'error';
  status: 'new' | 'followed_up' | 'won' | 'lost';
  followedUpAt: number | null;
  sources: { card?: Source; note?: Source; research?: Source; email?: Source };
  duplicateOf?: string | null;
}
export interface Profile {
  name: string;
  teamId: string;
  role: 'manager' | 'rep';
  updatedAt: number;
  /** The code used to join the team (security rules check it); empty for the team's owner. */
  joinCode?: string;
}
export interface Team {
  id: string;
  name: string;
  joinCode: string;
  ownerUid: string;
  sellerCompany: string;
  offering: string;
  event: string;
  createdAt: number;
}

export const emptyContact = (): Contact => ({ name: '', title: '', company: '', email: '', phone: '', website: '', location: '' });

const done = (p: Promise<unknown>) => p.catch((e) => console.warn('[MeetSnap] write failed (will retry when online?)', e));

// --- Profile & team ------------------------------------------------------------
export async function getProfile(uid: string): Promise<Profile | null> {
  const s = await getDoc(doc(db, 'ms_profiles', uid));
  return s.exists() ? (s.data() as Profile) : null;
}

export function watchTeam(teamId: string, cb: (t: Team | null) => void) {
  return onSnapshot(
    doc(db, 'ms_teams', teamId),
    (s) => cb(s.exists() ? ({ id: s.id, ...s.data() } as Team) : null),
    (e) => console.warn('team', e),
  );
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');

/** First launch: a personal team, so the app works right away. Others can join with the code. */
export async function createTeam(uid: string, name: string): Promise<Profile> {
  const ref = doc(collection(db, 'ms_teams'));
  const code = newCode();
  const team: Omit<Team, 'id'> = {
    name: `${name}'s team`,
    joinCode: code,
    ownerUid: uid,
    sellerCompany: '',
    offering: '',
    event: '',
    createdAt: Date.now(),
  };
  await setDoc(ref, team);
  await setDoc(doc(db, 'ms_joinCodes', code), { teamId: ref.id, createdAt: Date.now() });
  const profile: Profile = { name, teamId: ref.id, role: 'manager', updatedAt: Date.now() };
  await setDoc(doc(db, 'ms_profiles', uid), profile);
  return profile;
}

export async function joinTeam(uid: string, name: string, rawCode: string): Promise<Profile> {
  const code = rawCode.trim().toUpperCase();
  const s = await getDoc(doc(db, 'ms_joinCodes', code));
  if (!s.exists()) throw new Error(`No team has the code "${code}". Check it with your manager.`);
  const profile: Profile = { name, teamId: (s.data() as { teamId: string }).teamId, role: 'rep', joinCode: code, updatedAt: Date.now() };
  await setDoc(doc(db, 'ms_profiles', uid), profile);
  return profile;
}

export const saveProfile = (uid: string, p: Profile) => done(setDoc(doc(db, 'ms_profiles', uid), { ...p, updatedAt: Date.now() }));
export const updateTeam = (teamId: string, fields: Partial<Omit<Team, 'id'>>) => done(updateDoc(doc(db, 'ms_teams', teamId), fields));

// --- Leads ---------------------------------------------------------------------
const leadsCol = (teamId: string) => collection(db, 'ms_teams', teamId, 'leads');

export function watchLeads(teamId: string, cb: (leads: Lead[]) => void) {
  return onSnapshot(
    query(leadsCol(teamId), orderBy('createdAt', 'desc'), limit(500)),
    (s) => cb(s.docs.map((d) => ({ ...(d.data() as Lead), id: d.id }))),
    (e) => console.warn('leads', e),
  );
}

export function createLead(teamId: string, lead: Omit<Lead, 'id'>): Lead {
  const ref = doc(leadsCol(teamId));
  const full = { ...lead, id: ref.id };
  done(setDoc(ref, full));
  return full;
}

// --- Duplicate detection ----------------------------------------------------------
// Same person: same email, same phone number, or same name at the same company.
// Same company: same company website/email domain (not a free mail provider), or the same company name.
// The Android app uses the same rules (data/Duplicates.kt).
export interface Duplicate {
  lead: Lead;
  kind: 'person' | 'company';
  why: string;
}

const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'zoho.com', 'yandex.com', 'gmx.com', 'mail.com', 'rediffmail.com',
]);
const COMPANY_SUFFIX = /\b(inc|incorporated|ltd|limited|llc|llp|plc|pvt|private|corp|corporation|co|company|gmbh|ag|sa|bv)\b\.?/g;

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const companyKey = (s: string) => words(s).replace(COMPANY_SUFFIX, '').replace(/\s+/g, '');
const nameKey = (s: string) => words(s).replace(/\s+/g, '');
const emailKey = (s: string) => s.trim().toLowerCase();
/** The last 10 digits, so +91 98765 43210 and 098765-43210 match. Too short to be a phone number: no key. */
const phoneKey = (s: string) => {
  const d = s.replace(/\D/g, '');
  return d.length >= 7 ? d.slice(-10) : '';
};
/** The company's own domain, from the website or a work email; free mail providers don't count. */
function domainKey(c: Contact) {
  const fromSite = c.website.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].replace(/^www\./, '');
  const fromEmail = emailKey(c.email).split('@')[1] ?? '';
  const d = fromSite || fromEmail;
  return d.includes('.') && !FREE_MAIL.has(d) ? d : '';
}

/**
 * The lead this contact most likely duplicates: the same person first (so nobody emails them twice),
 * otherwise someone else at the same company (so two reps don't chase the same account).
 */
export function findDuplicate(leads: Lead[], c: Contact): Duplicate | undefined {
  const email = emailKey(c.email), phone = phoneKey(c.phone), name = nameKey(c.name), company = companyKey(c.company), domain = domainKey(c);
  for (const l of leads) {
    const o = l.contact;
    if (email && emailKey(o.email) === email) return { lead: l, kind: 'person', why: 'same email' };
    if (phone && phoneKey(o.phone) === phone) return { lead: l, kind: 'person', why: 'same phone number' };
    if (name && company && nameKey(o.name) === name && companyKey(o.company) === company) return { lead: l, kind: 'person', why: 'same name and company' };
  }
  for (const l of leads) {
    if (domain && domainKey(l.contact) === domain) return { lead: l, kind: 'company', why: 'same company domain' };
    if (company && companyKey(l.contact.company) === company) return { lead: l, kind: 'company', why: 'same company name' };
  }
  return undefined;
}

export const updateLead = (teamId: string, id: string, fields: Partial<Lead>) =>
  done(updateDoc(doc(leadsCol(teamId), id), { ...fields, updatedAt: Date.now() }));

export const deleteLead = (teamId: string, id: string) => done(deleteDoc(doc(leadsCol(teamId), id)));

/**
 * Deletes everything this person stored: the leads they captured in their current team, their profile and,
 * if they own the team and nobody else has leads in it, the team and its join code. Leads they captured in
 * a team they have since left stay with that team. Needs a connection.
 */
export async function deleteMyData(uid: string, profile: Profile | null) {
  const teamId = profile?.teamId;
  if (teamId) {
    const mine = await getDocs(query(leadsCol(teamId), where('ownerUid', '==', uid)));
    for (let i = 0; i < mine.docs.length; i += 400) {
      const batch = writeBatch(db);
      mine.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    const team = await getDoc(doc(db, 'ms_teams', teamId));
    const others = await getDocs(query(leadsCol(teamId), limit(1)));
    if (team.exists() && team.data().ownerUid === uid && others.empty) {
      const code = team.data().joinCode as string | undefined;
      if (code) await deleteDoc(doc(db, 'ms_joinCodes', code));
      await deleteDoc(team.ref);
    }
  }
  await deleteDoc(doc(db, 'ms_profiles', uid));
}

// --- Dashboard metrics -----------------------------------------------------------
const startOfToday = () => new Date(new Date().setHours(0, 0, 0, 0)).getTime();

export function metrics(leads: Lead[]) {
  const followed = leads.filter((l) => l.followedUpAt);
  const mins = followed.map((l) => (l.followedUpAt! - l.createdAt) / 60000).sort((a, b) => a - b);
  const median = mins.length ? (mins.length % 2 ? mins[(mins.length - 1) / 2] : (mins[mins.length / 2 - 1] + mins[mins.length / 2]) / 2) : null;
  return {
    today: leads.filter((l) => l.createdAt >= startOfToday()).length,
    hot: leads.filter((l) => l.score === 'hot').length,
    followed: followed.length,
    medianMinutes: median,
    total: leads.length,
  };
}

const rank: Record<Score, number> = { hot: 0, warm: 1, cold: 2 };
export const sortLeads = (leads: Lead[]) => [...leads].sort((a, b) => rank[a.score] - rank[b.score] || b.createdAt - a.createdAt);

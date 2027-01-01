// Everything the app keeps, and its shape on disk. Plain data, so that a backup reads plainly and never shifts with a name in the code.
import { formSpec, INDIA_SERVICES, checklist } from '../shared-libraries/web/docket-kit/index.js';

export const VERSION = 2;

export const empty = () => ({
  version: VERSION,
  company: {},
  papers: [],                       // { kind, title, file, validUntil }
  rule: { anyOf: [], noneOf: [], places: [], from: null, upTo: null, minDaysLeft: 3 },
  tenders: [],                      // { notice, changes, hidden, docs, docket, bid }
  learned: { labels: {}, usual: [], skip: [], accepted: [], declined: [] },
  process: { approver: false, ai: false },
  sources: {},                      // by source id: { on, looked, said, set: { what isn't secret } }
  ai: { provider: 'anthropic', model: '', limit: '5', spent: {} },
});

export const newDocket = () => ({ notNeeded: [], checked: [], files: {}, own: [] });

/** Reads records written by this version, and says so when it can't. */
export function readRecords(json) {
  if (json?.version !== VERSION) throw new Error(`These records were made by another version of the app (${json?.version ?? 'unknown'}).`);
  const base = empty();
  return { ...base, ...json, learned: { ...base.learned, ...json.learned }, process: { ...base.process, ...json.process }, ai: { ...base.ai, ...json.ai } };
}

/**
 * The company details that bid forms keep asking for. The words are general: a tender's own form comes first, and these
 * answers are carried into it. `alsoCalled` are other wordings that forms use.
 */
export const COMPANY = formSpec('company', 'Bidder information', [
  { id: 'name', label: 'Name of the company', required: true, group: 'Company', alsoCalled: ['Name of the bidder', 'Name of the party', 'Bidder name', "Bidder's name", 'Name of bidder', 'Name of the firm', 'Name of firm', 'Name of the agency', 'Name of the tenderer', 'Name of tenderer', 'Name of organisation', 'Company name', 'Name of the bidding firm', 'Name of the contractor', 'Legal name of the bidder', "Bidder's legal name"] },
  { id: 'kind', label: 'Type of company', type: 'CHOICE', group: 'Company', choices: ['Proprietorship', 'Partnership', 'LLP', 'Private limited', 'Public limited', 'Society or trust'], alsoCalled: ['Legal status', 'Constitution of the firm', 'Type of firm', 'Status of the firm', 'Type of organisation', 'Constitution'] },
  { id: 'started', label: 'Date of incorporation', type: 'DATE', group: 'Company', alsoCalled: ['Date of establishment', 'Date of incorporation establishment', 'Date of registration', 'Year of establishment', 'Date of incorporation of the firm', 'Date of commencement of business'] },
  { id: 'address', label: 'Registered address', required: true, group: 'Company', alsoCalled: ['Address', 'Address of the bidder', 'Full address', 'Registered office address', 'Office address', 'Office address for postal communication', 'Postal address', 'Address of the firm', 'Complete postal address', 'Correspondence address', 'Address of registered office', "Bidder's legal address", "Bidder's address"] },
  { id: 'pin', label: 'PIN code', check: 'PIN_CODE', group: 'Company', alsoCalled: ['PIN', 'Pincode', 'Postal code'] },
  { id: 'turnover', label: 'Average yearly turnover', type: 'MONEY', group: 'Company', alsoCalled: ['Average annual turnover', 'Average annual financial turnover', 'Annual turnover', 'Annual turn over', 'Average turnover for the last three years'] },
  { id: 'largest', label: 'Largest similar work done', type: 'MONEY', group: 'Company', alsoCalled: ['Value of similar work'] },
  { id: 'pan', label: 'PAN', required: true, check: 'PAN', group: 'Registrations', alsoCalled: ['PAN number', 'PAN no', 'PAN card number', 'Permanent account number', 'Income tax PAN', 'PAN of the bidder', 'PAN card no'] },
  { id: 'gstin', label: 'GSTIN', required: true, check: 'GSTIN', group: 'Registrations', alsoCalled: ['GST number', 'GST no', 'GST registration number', 'GST registration no', 'GSTIN number', 'GSTIN no', 'GST identification number'] },
  { id: 'epf', label: 'EPF number', group: 'Registrations', alsoCalled: ['EPF registration number', 'EPF registration no', 'EPF no', 'PF registration number', 'EPF code number', 'EPF code'] },
  { id: 'esi', label: 'ESI number', group: 'Registrations', alsoCalled: ['ESI registration number', 'ESI registration no', 'ESI no', 'ESIC number', 'ESIC registration number', 'ESI code'] },
  { id: 'udyam', label: 'Udyam number', check: 'UDYAM', group: 'Registrations', alsoCalled: ['Udyam registration number', 'Udyam registration no', 'MSME registration number', 'MSME number'] },
  { id: 'contact', label: 'Contact person', required: true, group: 'Contact', alsoCalled: ['Name of the contact person', 'Name of contact person', 'Contact person name', 'Authorised representative', 'Name of the authorised representative', 'Name of authorised signatory', 'Name of the authorised signatory', 'Name of authorized signatory'] },
  { id: 'role', label: 'Their role', group: 'Contact', alsoCalled: ['Designation', 'Designation of the contact person', 'Designation of the authorised signatory', 'Position', 'Capacity'] },
  { id: 'email', label: 'Email', type: 'EMAIL', required: true, group: 'Contact', alsoCalled: ['E-mail', 'Email id', 'E-mail id', 'Email address', 'E-mail address', 'Mail id'] },
  { id: 'phone', label: 'Phone', type: 'PHONE', required: true, group: 'Contact', alsoCalled: ['Telephone', 'Telephone number', 'Phone number', 'Phone no', 'Mobile', 'Mobile number', 'Mobile no', 'Contact number', 'Contact no', 'Telephone no', 'Tel no'] },
  { id: 'bank', label: 'Bank and branch', group: 'Contact', alsoCalled: ['Name of the bank', 'Bank name', 'Bank and branch name', 'Name of bank and branch'] },
]);

export const ownId = (title) => `own:${title}`;

/** The usual items, the ones this company has learned to add, and those added for this tender, as one list. */
export function listFor(docket, learned) {
  const own = [...new Set([...learned.usual, ...docket.own])].map((title) => ({ id: ownId(title), title, cover: 'TECHNICAL', kind: 'FORM', paper: null, onlyIf: null }));
  return checklist('docket', INDIA_SERVICES.title, [...INDIA_SERVICES.items, ...own]);
}

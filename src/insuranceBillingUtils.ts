export type ClientInsurancePolicy = {
  id: string
  clientId: string
  payerName: string
  memberId: string
  groupNumber: string
  planType: string
  subscriberName: string
  subscriberRelationship: string
  effectiveDate: string
  terminationDate: string
  status: string
  isPrimary: boolean
  copayCents: number | null
  deductibleRemainingCents: number | null
  notes: string
  createdAt: number
  updatedAt: number
}

export type EligibilityCheck = {
  id: string
  clientId: string
  policyId: string | null
  status: string
  payerName: string
  memberId: string
  copayCents: number | null
  deductibleRemainingCents: number | null
  coverageSummary: string
  checkedAt: number
  source: string
  createdAt: number
}

export type BillingInvoice = {
  id: string
  clientId: string
  appointmentId: string | null
  policyId: string | null
  invoiceNumber: string
  status: string
  totalCents: number
  amountPaidCents: number
  clientResponsibilityCents: number
  insuranceExpectedCents: number
  issuedAt: number | null
  dueAt: number | null
  paidAt: number | null
  memo: string
  createdAt: number
  updatedAt: number
}

export type InsuranceClaim = {
  id: string
  clientId: string
  appointmentId: string | null
  invoiceId: string | null
  policyId: string | null
  claimNumber: string
  status: string
  serviceCode: string
  serviceDate: number
  billedCents: number
  allowedCents: number | null
  paidCents: number | null
  patientResponsibilityCents: number
  payerName: string
  memberId: string
  submittedAt: number | null
  adjudicatedAt: number | null
  denialReason: string
  notes: string
  createdAt: number
  updatedAt: number
}

export type BillingWorkbenchSummary = {
  activePolicies: number
  eligibleClients: number
  draftInvoices: number
  openClaims: number
  outstandingClientBalanceCents: number
}

export type ClientBillingProfile = {
  clientId: string
  policies: ClientInsurancePolicy[]
  latestEligibility: EligibilityCheck | null
  openInvoiceCount: number
  openClaimCount: number
}

/** @deprecated Legacy tabs removed — workbench is single-page. */
export type BillingTab = 'workbench'

export type BillingWorkbenchRow = {
  id: string
  kind: string
  clientId: string
  clientName: string
  title: string
  subtitle: string
  statusLabel: string
  statusKey: string
  workflowStep: string | null
  needsReview: boolean
  nextAction: string
  appointmentId: string | null
  invoiceId: string | null
  claimId: string | null
  remittanceId: string | null
  amountCents: number | null
  feeCents: number | null
}

export type BillingWorkbenchSections = {
  readyToBill: BillingWorkbenchRow[]
  draftClaims: BillingWorkbenchRow[]
  submittedClaims: BillingWorkbenchRow[]
  paymentsToPost: BillingWorkbenchRow[]
  clientBalances: BillingWorkbenchRow[]
  needsReview: BillingWorkbenchRow[]
}

export type BillingWorkbenchHome = {
  connectionLabel: string
  connectionOk: boolean
  stubMode: boolean
  localOnlyNotice: string
  sections: BillingWorkbenchSections
}

export type BillingItemAdvanced = {
  claimNumber: string | null
  invoiceNumber: string | null
  clearinghouseReference: string | null
  eraRawSummary: string | null
  traceNumber: string | null
  claimNotes: string | null
}

export type ClaimReadinessResult = {
  ready: boolean
  readinessStatus: string
  missingItems: string[]
  checklistMessage: string
}

export type AppointmentClinicalFields = {
  appointmentId: string
  diagnosisCodes: string[]
  serviceCode: string
  placeOfService: string
  renderingClinician: string
  serviceModifiers: string[]
}

export type BillingClaimClinical = {
  diagnosisCodes: string[]
  serviceCode: string
  placeOfService: string
  renderingClinician: string
  serviceModifiers: string[]
}

export type BillingAuditEntry = {
  action: string
  details: string
  createdAt: number
  entityId: string | null
}

export type BillingDenialDetail = {
  denialReason: string
  payerNote: string
  nextAction: string
  outcome: string
}

export type EraPostingPreviewLine = {
  lineId: string
  claimId: string | null
  claimNumber: string
  clientId: string | null
  invoiceId: string | null
  matched: boolean
  alreadyPosted: boolean
  billedCents: number
  insurancePaidCents: number
  allowedAmountCents: number | null
  clientResponsibilityCents: number
  adjustmentCents: number
  remainingClientBalanceCents: number
  invoicePaidAfterCents: number
  invoiceStatusAfter: string
  claimStatusAfter: string
  validationIssues: string[]
  needsReview: boolean
}

export type EraPostingPreview = {
  remittanceId: string
  lines: EraPostingPreviewLine[]
  totalInsurancePaidCents: number
  totalAllowedCents: number
  totalClientResponsibilityCents: number
  totalAdjustmentCents: number
  unmatchedLineCount: number
  canPost: boolean
  blockingMessage: string | null
}

export type ClientBalanceLedgerEntry = {
  id: string
  clientId: string
  entryType: string
  amountCents: number
  balanceAfterCents: number
  description: string
  appointmentId: string | null
  invoiceId: string | null
  claimId: string | null
  paymentId: string | null
  entryDate: number
  createdAt: number
}

export type BillingItemDetail = {
  row: BillingWorkbenchRow
  serviceLabel: string
  payerName: string | null
  eligibilityStatus: string | null
  invoiceStatus: string | null
  claimStatus: string | null
  workflowSteps: string[]
  advanced: BillingItemAdvanced
  readiness: ClaimReadinessResult | null
  clinical: AppointmentClinicalFields | null
  claimClinical: BillingClaimClinical | null
  auditTrail: BillingAuditEntry[]
  testSubmissionWarning: string | null
  denial: BillingDenialDetail | null
  paymentPreview: EraPostingPreview | null
  ledger: ClientBalanceLedgerEntry[]
}

export type BillableAppointmentRow = {
  appointmentId: string
  clientId: string
  startTime: number
  endTime: number
  title: string
  appointmentType: string
  feeCents: number
  hasInvoice: boolean
  hasClaim: boolean
  invoiceId: string | null
  claimId: string | null
  invoiceStatus: string | null
  claimStatus: string | null
}

export type EraRemittance = {
  id: string
  payerName: string
  traceNumber: string
  checkOrEftNumber: string
  totalPaidCents: number
  remittanceDate: number
  status: string
  raw835Summary: string
  createdAt: number
  postedAt: number | null
  lineCount: number
}

export type EraPaymentLine = {
  id: string
  remittanceId: string
  claimId: string | null
  claimNumber: string
  clientId: string | null
  paidCents: number
  allowedCents: number | null
  adjustmentCents: number
  patientResponsibilityCents: number
  remarkCodes: string
  matched: boolean
  posted: boolean
  createdAt: number
}

export type ClearinghouseConfig = {
  vendorName: string
  apiBaseUrl: string
  submitterId: string
  enabled: boolean
  useStub: boolean
  lastConnectionAt: number | null
  lastConnectionStatus: string
  notes: string
  updatedAt: number
}

export function formatApptDateTime(start: number, end: number): string {
  const d = new Date(start * 1000).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
  const t0 = new Date(start * 1000).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })
  const t1 = new Date(end * 1000).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })
  return `${d} · ${t0} – ${t1}`
}

export function formatUsdFromCents(cents: number): string {
  const dollars = cents / 100
  if (Number.isInteger(dollars)) return `$${dollars}`
  return `$${dollars.toFixed(2)}`
}

export function formatShortDate(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function eligibilityLabel(status: string): string {
  switch (status) {
    case 'eligible':
      return 'Eligible'
    case 'ineligible':
      return 'Ineligible'
    case 'pending':
      return 'Pending'
    default:
      return 'Unknown'
  }
}

export function statusBadgeClass(kind: string, status: string): string {
  const s = status.toLowerCase()
  if (kind === 'eligibility') {
    if (s === 'eligible') return 'ib-badge ib-badge--ok'
    if (s === 'ineligible') return 'ib-badge ib-badge--bad'
    if (s === 'pending') return 'ib-badge ib-badge--warn'
    return 'ib-badge'
  }
  if (s === 'missing_info') return 'ib-badge ib-badge--warn'
  if (s === 'ready_to_submit') return 'ib-badge ib-badge--ok'
  if (s === 'submitted_test') return 'ib-badge ib-badge--warn'
  if (s === 'paid' || s === 'accepted') return 'ib-badge ib-badge--ok'
  if (s === 'denied' || s === 'void') return 'ib-badge ib-badge--bad'
  if (s === 'needs_review' || s === 'partial') return 'ib-badge ib-badge--warn'
  if (s === 'issued' || s === 'submitted') return 'ib-badge ib-badge--warn'
  return 'ib-badge'
}

/** Plain-language billing terms for therapist-facing UI. */
export const BILLING_TERMS: Record<string, string> = {
  era: 'Insurance payment report',
  '835': 'Insurance payment report',
  clearinghouse: 'Claim submission connection',
  claim_reference: 'Submission reference',
  submission_reference: 'Submission reference',
  patient_responsibility: 'Client responsibility',
  adjustment: 'Write-off / adjustment',
  pos: 'Location type',
}

export function billingTermLabel(key: string): string {
  return BILLING_TERMS[key.toLowerCase()] ?? key
}

export function ledgerEntryLabel(entryType: string): string {
  switch (entryType) {
    case 'appointment_charge':
      return 'Appointment charge'
    case 'invoice_created':
      return 'Invoice created'
    case 'insurance_payment':
      return 'Insurance payment'
    case 'adjustment_writeoff':
      return 'Write-off / adjustment'
    case 'client_payment':
      return 'Client payment'
    case 'balance_change':
      return 'Balance change'
    default:
      return entryType.replace(/_/g, ' ')
  }
}

export function auditActionLabel(action: string): string {
  switch (action) {
    case 'invoice_created_from_appointment':
      return 'Invoice created from session'
    case 'claim_created_from_appointment':
      return 'Insurance claim created from session'
    case 'claim_marked_ready_to_submit':
      return 'Claim marked ready to submit'
    case 'claim_submitted':
      return 'Claim submitted'
    case 'claim_submitted_test_mode':
      return 'Claim submitted in test mode'
    case 'payment_report_imported':
      return 'Insurance payment report imported'
    case 'payment_posted':
      return 'Insurance payment posted'
    case 'client_payment_recorded':
      return 'Client payment recorded'
    case 'client_balance_updated':
      return 'Client balance updated'
    case 'billing_item_marked_needs_review':
      return 'Item moved to Needs review'
    default:
      return action.replace(/_/g, ' ')
  }
}

export function readinessStatusLabel(status: string): string {
  switch (status) {
    case 'missing_info':
      return 'Missing info'
    case 'ready_to_submit':
      return 'Ready to submit'
    case 'submitted':
      return 'Submitted'
    case 'needs_review':
      return 'Needs review'
    case 'paid':
      return 'Paid'
    case 'denied':
      return 'Denied'
    default:
      return status
  }
}

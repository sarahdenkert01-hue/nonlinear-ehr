import { invoke } from '@tauri-apps/api/core'

export async function logIntakeTreatmentDraftAudit(
  clientId: string,
  intakeFormId: string | null,
  treatmentPlanId: string,
  action: 'generated' | 'accepted' | 'dismissed',
  itemKind: string,
  details: string,
  onAuditRefresh: () => void,
): Promise<void> {
  await invoke('log_intake_treatment_draft_audit', {
    payload: {
      client_id: clientId,
      intake_form_id: intakeFormId,
      treatment_plan_id: treatmentPlanId,
      action,
      item_kind: itemKind,
      details,
    },
  })
  onAuditRefresh()
}

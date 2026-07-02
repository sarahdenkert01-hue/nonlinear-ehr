mod billing;
mod billing_workbench;
mod clearinghouse;
mod db;
mod insurance_billing;
mod forms;
mod intake;
mod local_ai;
mod scheduling;
mod treatment_plans;
use std::fs;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default()
    .setup(|app| {
      match db::init_db_state(app) {
        Ok(db_state) => {
          app.manage(db_state);
          println!("Database initialized successfully.");
        }
        Err(err) => {
          eprintln!("Database initialization failed: {err}");
          eprintln!("App will continue in degraded mode with fallback local paths.");

          let fallback_db_path = std::env::temp_dir().join("nonlinear_ehr_recovery.sqlite3");
          let fallback_backup_dir = std::env::temp_dir().join("nonlinear_ehr_backups");
          if let Err(dir_err) = fs::create_dir_all(&fallback_backup_dir) {
            eprintln!("Failed creating fallback backup dir: {dir_err}");
          }
          match db::open_conn(&fallback_db_path).and_then(|conn| db::apply_migrations(&conn)) {
            Ok(()) => eprintln!("Fallback database initialized with migrations."),
            Err(fallback_err) => eprintln!(
              "Fallback database migration failed (commands may error): {fallback_err}"
            ),
          }
          app.manage(db::DbState {
            db_path: fallback_db_path,
            backup_dir: fallback_backup_dir,
          });
        }
      }

      if cfg!(debug_assertions) {
        let plugin_result = app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        );
        if let Err(err) = plugin_result {
          eprintln!("Failed to initialize log plugin: {err}");
        }
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      db::list_clients,
      db::list_deleted_clients,
      db::create_client,
      db::update_client,
      db::delete_client,
      db::restore_client,
      db::save_session_note,
      db::extract_clinical_data,
      db::generate_soap_note,
      db::regenerate_next_session_focus,
      db::refine_soap_note,
      local_ai::check_local_ai_status,
      local_ai::set_local_ai_model,
      local_ai::try_start_ollama_engine,
      local_ai::open_ai_engine_download_page,
      local_ai::pull_local_ai_model,
      local_ai::verify_local_ai,
      local_ai::update_local_ai_prefs,
      local_ai::test_smart_notes_engine,
      db::transcribe_audio_locally,
      db::create_soap_version,
      db::list_soap_versions,
      db::set_current_soap_version,
      db::sign_session_note,
      db::unlock_session_note,
      db::get_latest_session_note,
      db::get_session_note_by_id,
      db::create_session_note_from_appointment,
      db::global_search,
      db::list_recent_session_notes,
      db::list_client_timeline_events,
      db::get_latest_deleted_session_note,
      db::delete_session_note,
      db::restore_session_note,
      db::list_audit_logs,
      db::list_entity_audit_trail,
      db::log_intake_treatment_draft_audit,
      db::log_compass_workflow_action,
      db::get_db_info,
      db::list_backups,
      db::create_backup,
      db::restore_from_backup,
      intake::get_latest_intake_form,
      intake::save_intake_form,
      intake::soft_delete_intake_form,
      intake::restore_intake_form,
      intake::list_deleted_intake_forms,
      treatment_plans::list_treatment_plans,
      treatment_plans::list_deleted_treatment_plans,
      treatment_plans::get_treatment_plan_full,
      treatment_plans::create_treatment_plan,
      treatment_plans::update_treatment_plan,
      treatment_plans::record_treatment_plan_review,
      treatment_plans::update_treatment_plan_goal_progress,
      treatment_plans::update_treatment_plan_objective_progress,
      treatment_plans::list_active_plan_link_targets,
      treatment_plans::update_progress_from_note,
      treatment_plans::soft_delete_treatment_plan,
      treatment_plans::restore_treatment_plan,
      treatment_plans::create_treatment_plan_goal,
      treatment_plans::update_treatment_plan_goal,
      treatment_plans::soft_delete_treatment_plan_goal,
      treatment_plans::create_treatment_plan_objective,
      treatment_plans::update_treatment_plan_objective,
      treatment_plans::soft_delete_treatment_plan_objective,
      treatment_plans::create_treatment_plan_intervention,
      treatment_plans::update_treatment_plan_intervention,
      treatment_plans::soft_delete_treatment_plan_intervention,
      treatment_plans::reorder_treatment_plan_goal,
      treatment_plans::reorder_treatment_plan_objective,
      treatment_plans::reorder_treatment_plan_intervention,
      treatment_plans::export_treatment_plan_text,
      scheduling::list_appointment_tags,
      scheduling::create_appointment_tag,
      scheduling::update_appointment_tag,
      scheduling::delete_appointment_tag,
      scheduling::list_appointments,
      scheduling::create_appointment,
      scheduling::update_appointment,
      scheduling::soft_delete_appointment,
      scheduling::restore_appointment,
      billing::get_appointment_billing,
      billing::update_appointment_billing,
      insurance_billing::get_billing_workbench_summary,
      insurance_billing::get_client_billing_profile,
      insurance_billing::list_client_insurance_policies,
      insurance_billing::save_client_insurance_policy,
      insurance_billing::soft_delete_client_insurance_policy,
      insurance_billing::import_client_insurance_from_forms,
      insurance_billing::run_eligibility_check,
      insurance_billing::list_eligibility_checks,
      insurance_billing::list_billing_invoices,
      insurance_billing::create_invoice_from_appointment,
      insurance_billing::update_billing_invoice,
      insurance_billing::list_insurance_claims,
      insurance_billing::create_claim_from_appointment,
      insurance_billing::update_insurance_claim,
      insurance_billing::list_client_billable_appointments,
      insurance_billing::list_era_remittances,
      insurance_billing::list_era_payment_lines,
      insurance_billing::import_era_835,
      insurance_billing::post_era_remittance,
      insurance_billing::preview_era_posting,
      insurance_billing::get_claim_readiness,
      insurance_billing::get_claim_readiness_for_appointment,
      insurance_billing::update_appointment_billing_clinical,
      insurance_billing::list_client_balance_ledger,
      insurance_billing::record_client_payment,
      clearinghouse::get_clearinghouse_config,
      clearinghouse::save_clearinghouse_config,
      clearinghouse::test_clearinghouse_connection,
      clearinghouse::submit_claim_via_clearinghouse,
      clearinghouse::submit_eligibility_via_clearinghouse,
      billing_workbench::get_billing_workbench_home,
      billing_workbench::get_billing_item_detail,
      forms::list_form_templates,
      forms::get_form_template,
      forms::create_form_template,
      forms::update_form_template,
      forms::archive_form_template,
      forms::duplicate_form_template,
      forms::list_client_forms,
      forms::assign_client_form,
      forms::update_client_form,
      forms::list_form_packets,
      forms::get_form_packet,
      forms::create_form_packet,
      forms::duplicate_form_packet,
      forms::update_form_packet,
      forms::assign_form_packet_to_client,
      forms::summarize_intake_form_responses
    ]);

  let run_result = builder.run(tauri::generate_context!());
  if let Err(err) = run_result {
    eprintln!("Tauri application runtime error: {err}");
  }
}

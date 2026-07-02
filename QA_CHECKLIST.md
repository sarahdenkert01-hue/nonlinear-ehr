# Manual QA Checklist

Use this checklist to validate the full therapist workflow in the app from client intake through documentation, treatment planning, and follow-up.

## 1) Create client

### Steps to perform
- Open `Clients`.
- In `New Client`, enter at least `Name`.
- Click `Create client`.

### Expected result
- New client appears in `Client list`.
- New client is selected automatically.
- Success message appears.

### What to check if it fails
- Confirm `Name` is not empty.
- Check for visible form error banner.
- Check browser/Tauri console for `saveClient failed`.
- Confirm DB migration ran and `clients` table exists.

## 2) Complete intake

### Steps to perform
- Open `Intake`.
- Select the created client.
- Fill multiple intake sections (presenting concerns, goals, symptom checklist, etc.).
- Click `Save now` (or wait for autosave).

### Expected result
- Intake record is created/updated.
- Autosave state changes to saved timestamp.
- Status shows `Intake saved.`

### What to check if it fails
- Confirm a client is selected.
- Check autosave/error label text.
- Check console for `performSave failed` / `loadIntake failed`.
- Verify `save_intake_form` command is callable.

## 3) Generate treatment plan draft from intake

### Steps to perform
- Open `Treatment Plan`.
- Select same client.
- Create/open a plan.
- Click `Generate from Intake`.
- Click `Open review` in draft-ready card.
- Accept at least one suggested goal/objective/intervention.

### Expected result
- Draft review modal opens.
- Accepted suggestions are inserted into plan.
- Dismissed suggestions disappear from modal.
- Audit log entries are created for draft actions.

### What to check if it fails
- Confirm intake exists and has usable content.
- Confirm plan is active/open.
- Check status for generation/audit errors.
- Verify related invoke commands (`get_latest_intake_form`, create goal/objective/intervention, audit log).

## 4) Build/edit treatment plan manually

### Steps to perform
- In `Treatment Plan`, add goal/objective/intervention manually.
- Edit titles/status/target dates.
- Reorder items with arrow buttons.
- Delete one nested item and confirm prompt.

### Expected result
- Items create/update/reorder/delete correctly.
- UI refreshes and reflects latest plan state.
- No orphaned or duplicate nested items after refresh.

### What to check if it fails
- Use `Refresh` and verify both plan list + selected plan detail refresh.
- Check status for specific failure message.
- Check console for `loadFull failed` / `flushPlanSave failed`.

## 5) Create appointment

### Steps to perform
- Open `Schedule`.
- Click `New appointment`.
- Fill client, title, start/end, optional location/tag.
- Click `Save`.

### Expected result
- Appointment appears in week grid on correct day/time.
- Status shows `Appointment created.`

### What to check if it fails
- Confirm `start` and `end` are valid and end is after start.
- Verify selected client is valid.
- Check status and console for `saveAppointment failed`.

## 6) Create note from appointment

### Steps to perform
- In `Schedule`, on an appointment card, click `Create session note`.

### Expected result
- App navigates to Notes context for the appointment’s client.
- A session note is created/loaded.
- Status indicates note opened.

### What to check if it fails
- Confirm appointment is not archived.
- Check status for command error.
- Check console for `createNoteFromAppointment failed`.

## 7) Generate AI note

### Steps to perform
- In `Notes`, enter Brain Dump text.
- Click `Generate note`.
- Optionally run refine actions.

### Expected result
- SOAP/note content populates.
- Version history updates when applicable.
- Status shows generation completion.

### What to check if it fails
- Ensure note is not signed/locked.
- Ensure Brain Dump is non-empty.
- Check status for generate/refine failure details.

## 8) Link note to treatment plan

### Steps to perform
- In `Notes`, use plan-link controls to link goal/objective targets.
- Save the note.

### Expected result
- Linked goal/objective IDs persist after reload.
- Linked treatment-plan-addressed text persists.

### What to check if it fails
- Confirm a client + active treatment plan exist.
- Reload note and verify linked IDs still present.
- Check status for save/linking errors.

## 9) Sign note

### Steps to perform
- In `Notes`, click `Sign note`.

### Expected result
- Note is marked signed/locked.
- Editing/generation actions become disabled.
- Status shows sign success.

### What to check if it fails
- Confirm note exists and is loaded.
- Check whether required fields/content are missing.
- Check status for signing command error.

## 10) Update progress from note

### Steps to perform
- From Notes progress update action, apply progress updates to linked plan items.
- Open `Treatment Plan` review mode and inspect affected goals/objectives.

### Expected result
- Linked goal/objective progress status/notes update.
- Last reviewed timestamps update when expected.

### What to check if it fails
- Confirm note has linked goal/objective IDs.
- Confirm linked items still exist in active plan.
- Check status for `update_progress_from_note` failures.

## 11) Review client summary/timeline

### Steps to perform
- Open `Client Summary`.
- Select client.
- Review intake summary, active plans, recent notes, progress, extracted markers, and timeline.
- Toggle timeline filters.

### Expected result
- Data loads without errors.
- Timeline filters change displayed events correctly.
- Recent items reflect actions performed in this QA pass.

### What to check if it fails
- Confirm selected client has data.
- Check status for summary load errors.
- Verify linked entities (notes/plans/intake) exist and are not archived.

## 12) Use Clinical Compass send-to-workflow

### Steps to perform
- Open `Clinical Compass`.
- Select client and topic.
- Use:
  - `Add documentation phrase to current note`
  - `Add treatment plan idea to current treatment plan`
  - `Save therapist prompt to next session focus`
- Confirm each in modal.

### Expected result
- Note phrase inserts into current note draft.
- Plan idea creates a new goal on active plan.
- Next session focus text updates on note.
- Audit entries log workflow actions.

### What to check if it fails
- Confirm client selected.
- Confirm current note exists and is not signed for note-target actions.
- Confirm active treatment plan exists for plan idea action.
- Check status and console for `applyWorkflowAction failed`.

## 13) Search for client/note/plan content

### Steps to perform
- Use Global Search input.
- Search by:
  - client name
  - key phrase from note
  - treatment plan title or goal text
- Click results to navigate.

### Expected result
- Results include expected entity types.
- Clicking result navigates/selects the right context.
- Snippets are relevant to query.

### What to check if it fails
- Confirm data exists and was saved before searching.
- Try broader terms and remove filters (if any).
- Check status for `global_search` failure.

## 14) Archive/restore records

### Steps to perform
- Archive and restore at least:
  - client (from Clients page)
  - intake (from Intake page)
  - treatment plan (from Treatment Plan page)
  - appointment (from Schedule page)
  - note (from Notes page)

### Expected result
- Archived items move out of active lists into archived lists/views.
- Restore returns items to active state.
- Related views refresh and show consistent counts/state.

### What to check if it fails
- Confirm correct record ID/action target.
- Confirm list refresh occurred after action.
- Check status and console error logs for archive/restore handler failures.

---

## Optional QA Notes Template

- Environment:
- Build/version:
- Test client used:
- Passed sections:
- Failed sections:
- Bugs filed:


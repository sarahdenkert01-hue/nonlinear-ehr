# Nonlinear EHR

**Desktop behavioral health workflow prototype with local AI-assisted documentation and clinical decision support.**

Nonlinear EHR explores how a clinician-facing electronic health record can help organize intake, documentation, treatment plans, scheduling, and billing workflows while keeping review and decision-making with the clinician.

## Implemented workflow areas

- Client and intake workflows, including guided intake and form handling.
- Session documentation and treatment planning.
- Clinical Compass views and intake-draft audit logging.
- Scheduling, billing, and insurance workflow interfaces.
- Local AI integration through Ollama; preferences and model configuration are handled by the desktop application.

## Architecture

| Layer | Technology |
| --- | --- |
| Interface | React, TypeScript, Vite |
| Desktop shell | Tauri |
| Application backend | Rust and local database workflows |
| Optional local language-model integration | Ollama |

`src/` contains the interface and `src-tauri/` contains desktop/backend functionality. `src-tauri/src/local_ai.rs` implements local AI configuration; `src/intakeDraftAudit.ts` contains intake-draft audit handling.

## Clinical AI evaluation opportunities

The project provides a foundation for evaluating whether AI-assisted clinical drafts preserve source facts, avoid unsupported symptoms or conclusions, and remain editable and reviewable. Those are evaluation objectives, not claims that model performance has been clinically validated.

## Quality assurance

The repository includes a [manual QA checklist](QA_CHECKLIST.md) covering key clinical workflows, saves, intake behavior, and treatment plan updates. The checklist is a testing resource, not evidence that every item passes in the current version.

## Development

Requires Node.js/npm and the platform-specific Tauri prerequisites for desktop development. Ollama is needed only for the relevant local AI workflows.

```sh
npm install
npm run dev
# To launch the desktop app with the Tauri development tooling:
npm run tauri dev
```

Use `npm run lint` and `npm run build` for the available project checks. Consult the current source and manual QA checklist for additional setup and verification.

## Scope, privacy and limitations

This is a development prototype, not a certified production EHR. Do not enter real client information into development or demonstration environments. Local AI does not by itself establish confidentiality, security, or HIPAA compliance. Any clinical deployment would require separate validation, privacy/security review, and operational controls.

**Role:** clinician/product owner, clinical workflow and requirements design, AI-assisted development, iterative quality assurance.

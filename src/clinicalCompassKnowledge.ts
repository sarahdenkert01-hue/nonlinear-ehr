export type CompassCategory =
  | 'Anxiety / Panic'
  | 'Trauma / Nervous System'
  | 'ADHD / Executive Functioning'
  | 'Autism / Neurodivergent Support'
  | 'Depression'
  | 'Emotional Regulation'
  | 'Documentation Language'
  | 'Treatment Planning'
  | 'Risk / Safety Considerations'

export type CompassTopic = {
  id: string
  category: CompassCategory
  title: string
  overview: string
  commonTherapyTargets: string[]
  possibleInterventions: string[]
  therapistPrompts: string[]
  documentationPhrases: string[]
  treatmentPlanIdeas: string[]
}

export const CLINICAL_COMPASS_TOPICS: CompassTopic[] = [
  {
    id: 'anxiety-panic-foundations',
    category: 'Anxiety / Panic',
    title: 'Anxiety and panic support foundations',
    overview:
      'Anxiety-related activation may be relevant to consider when clients describe worry, avoidance, racing thoughts, or panic-like episodes.',
    commonTherapyTargets: [
      'Improve ability to identify early anxiety cues',
      'Reduce avoidance that limits functioning',
      'Increase tolerance for uncertainty and body sensations',
    ],
    possibleInterventions: [
      'Psychoeducation about anxiety cycles and nervous-system activation',
      'Gradual exposure planning with collaborative pacing',
      'Grounding and breath pacing matched to client preference',
    ],
    therapistPrompts: [
      'When do you first notice activation building in your day?',
      'What helps even a little when anxiety starts to rise?',
      'What situations are you currently working around or avoiding?',
    ],
    documentationPhrases: [
      'Client described anxiety-related activation in context of daily stressors.',
      'Session focused on identifying triggers, cues, and collaborative coping responses.',
      'Interventions emphasized pacing, grounding, and avoidance-reduction planning.',
    ],
    treatmentPlanIdeas: [
      'Increase use of regulation skills during early anxiety cues.',
      'Practice planned approach steps in previously avoided situations.',
      'Track anxiety intensity and response effectiveness between sessions.',
    ],
  },
  {
    id: 'trauma-nervous-system-stabilization',
    category: 'Trauma / Nervous System',
    title: 'Trauma-informed stabilization and regulation',
    overview:
      'Trauma-related stress responses may be relevant to consider when clients report hypervigilance, shutdown, intrusive experiences, or nervous-system overwhelm.',
    commonTherapyTargets: [
      'Build present-moment safety and orientation capacity',
      'Increase window of tolerance for emotional and somatic activation',
      'Support pacing and choice-making in trauma processing readiness',
    ],
    possibleInterventions: [
      'Nervous-system mapping and body-based grounding options',
      'Resource development, containment, and stabilization routines',
      'Collaborative titration of difficult material to reduce overwhelm',
    ],
    therapistPrompts: [
      'What signals tell you your system is moving into overwhelm or shutdown?',
      'Which grounding options feel safest or most accessible right now?',
      'What boundaries or pacing would help this work feel manageable?',
    ],
    documentationPhrases: [
      'Client described trauma-related stress responses impacting daily functioning.',
      'Session emphasized stabilization, safety, and regulation before deeper processing.',
      'Therapist reinforced client choice, pacing, and consent-based exploration.',
    ],
    treatmentPlanIdeas: [
      'Increase reliability of self-selected stabilization routines.',
      'Strengthen ability to recognize and respond to activation thresholds.',
      'Develop a collaborative coping and support plan for high-stress periods.',
    ],
  },
  {
    id: 'adhd-executive-function-support',
    category: 'ADHD / Executive Functioning',
    title: 'Executive functioning support structure',
    overview:
      'Executive functioning challenges may be relevant to consider when clients describe task initiation difficulty, disorganization, time-blindness, or inconsistent follow-through.',
    commonTherapyTargets: [
      'Improve task initiation and completion consistency',
      'Reduce overwhelm from planning and prioritization demands',
      'Increase use of external supports and routines',
    ],
    possibleInterventions: [
      'Break tasks into very small action steps with cue-based starts',
      'Use visual planning and time-estimation scaffolds',
      'Review barriers and iterate routines weekly',
    ],
    therapistPrompts: [
      'Where in the task cycle do things usually stall?',
      'What environmental cues help you begin most reliably?',
      'What would “good enough” completion look like this week?',
    ],
    documentationPhrases: [
      'Client reported executive functioning barriers affecting consistency.',
      'Session focused on reducing activation around planning and follow-through.',
      'Interventions targeted micro-steps, external cues, and routine iteration.',
    ],
    treatmentPlanIdeas: [
      'Implement a daily cue-based startup routine.',
      'Use one structured planning tool and review adherence weekly.',
      'Track completion rate of prioritized tasks across sessions.',
    ],
  },
  {
    id: 'autism-neurodivergent-support',
    category: 'Autism / Neurodivergent Support',
    title: 'Neurodivergent-affirming support planning',
    overview:
      'Neurodivergent support needs may be relevant to consider when clients report sensory load, masking strain, transition difficulty, or communication mismatch.',
    commonTherapyTargets: [
      'Reduce exhaustion linked to masking and overload',
      'Increase self-advocacy around sensory and relational needs',
      'Build predictable routines and transition supports',
    ],
    possibleInterventions: [
      'Sensory profiling and accommodation brainstorming',
      'Energy accounting and recovery planning',
      'Communication mapping for high-stress interactions',
    ],
    therapistPrompts: [
      'Which environments feel most draining versus sustainable?',
      'What accommodations would make your week more manageable?',
      'How do you know when you are nearing shutdown or overload?',
    ],
    documentationPhrases: [
      'Client identified neurodivergent support needs affecting functioning.',
      'Session emphasized accommodation-focused and affirming planning.',
      'Interventions targeted sensory load management and communication supports.',
    ],
    treatmentPlanIdeas: [
      'Develop a personalized overload-prevention and recovery plan.',
      'Practice communication scripts for requesting accommodations.',
      'Increase consistency of transition supports in key settings.',
    ],
  },
  {
    id: 'depression-behavioral-support',
    category: 'Depression',
    title: 'Depression-informed engagement supports',
    overview:
      'Depressive symptoms may be relevant to consider when clients report low mood, fatigue, reduced motivation, hopelessness themes, or reduced functioning.',
    commonTherapyTargets: [
      'Increase engagement in meaningful and regulating activities',
      'Strengthen self-compassionate coping during low-energy periods',
      'Improve consistency of sleep/activity routines',
    ],
    possibleInterventions: [
      'Behavioral activation with low-barrier action planning',
      'Values-aligned activity scheduling',
      'Cognitive and emotion-labeling skills for self-critical patterns',
    ],
    therapistPrompts: [
      'What activities still offer even brief relief or meaning?',
      'What feels realistic when energy is lowest?',
      'How does self-talk shift during difficult days?',
    ],
    documentationPhrases: [
      'Client described depressive symptoms and related functional impact.',
      'Session targeted activation, pacing, and compassionate coping.',
      'Interventions emphasized realistic task design and routine stabilization.',
    ],
    treatmentPlanIdeas: [
      'Increase completion of brief values-aligned activities weekly.',
      'Track mood and energy alongside routine consistency.',
      'Apply self-compassion statements during high self-criticism periods.',
    ],
  },
  {
    id: 'emotional-regulation-skills',
    category: 'Emotional Regulation',
    title: 'Emotion regulation and response flexibility',
    overview:
      'Regulation support may be relevant to consider when clients describe intense reactivity, rapid escalation, prolonged dysregulation, or difficulty returning to baseline.',
    commonTherapyTargets: [
      'Increase awareness of escalation cues',
      'Expand range of regulation options',
      'Shorten recovery time after emotional spikes',
    ],
    possibleInterventions: [
      'Emotion labeling and body signal tracking',
      'Distress tolerance sequences and urge-surfing',
      'Co-regulation and post-incident review planning',
    ],
    therapistPrompts: [
      'What changes first—thoughts, emotions, or body sensations?',
      'Which skill is easiest to access when intensity is high?',
      'What helps you come back after escalation?',
    ],
    documentationPhrases: [
      'Client worked on identifying escalation patterns and regulation options.',
      'Session emphasized response flexibility and recovery planning.',
      'Interventions focused on cue recognition, distress tolerance, and repair.',
    ],
    treatmentPlanIdeas: [
      'Use one planned regulation sequence during escalating moments.',
      'Document trigger-cue-response-recovery chains between sessions.',
      'Increase use of recovery supports following high-intensity events.',
    ],
  },
  {
    id: 'documentation-language-reference',
    category: 'Documentation Language',
    title: 'Neutral and clinically grounded documentation language',
    overview:
      'Documentation language may be relevant to consider for clarity, neutrality, and alignment with observed data and client-reported experience.',
    commonTherapyTargets: [
      'Improve precision and neutrality in chart language',
      'Differentiate client report from clinician observation',
      'Support continuity of care with concise summaries',
    ],
    possibleInterventions: [
      'Use structured sentence stems for consistency',
      'Anchor statements to observed or reported data',
      'Separate hypothesis language from confirmed information',
    ],
    therapistPrompts: [
      'What was directly observed versus reported by the client?',
      'Is this phrase descriptive rather than inferential?',
      'Would another clinician quickly understand the plan from this note?',
    ],
    documentationPhrases: [
      'Client reported [symptom/concern] in context of [stressor].',
      'Session focused on [skill/intervention], with client response of [observed outcome].',
      'Plan includes [specific next step] prior to next session.',
    ],
    treatmentPlanIdeas: [
      'Translate broad goals into measurable, behavior-linked objectives.',
      'Document intervention-response patterns to guide plan updates.',
      'Use periodic review notes to summarize progress trends.',
    ],
  },
  {
    id: 'treatment-planning-structure',
    category: 'Treatment Planning',
    title: 'Treatment plan development and iteration',
    overview:
      'Treatment planning support may be relevant to consider when translating intake concerns into collaborative, trackable clinical priorities.',
    commonTherapyTargets: [
      'Clarify priority domains based on client goals and functional impact',
      'Align interventions with measurable objectives',
      'Improve plan review cadence and adjustment logic',
    ],
    possibleInterventions: [
      'Goal-objective-intervention mapping',
      'Review-date scheduling and status tracking',
      'Progress trend summaries using recent note data',
    ],
    therapistPrompts: [
      'Which goal has the highest functional relevance right now?',
      'How will progress be observed or measured this month?',
      'Which interventions appear most responsive based on recent sessions?',
    ],
    documentationPhrases: [
      'Treatment plan priorities were reviewed and aligned with current client goals.',
      'Objectives were refined to increase measurability and session relevance.',
      'Interventions were adjusted based on observed response and barriers.',
    ],
    treatmentPlanIdeas: [
      'Set one measurable objective per priority domain.',
      'Add review checkpoints for goal/objective status updates.',
      'Track intervention-response patterns for plan adjustments.',
    ],
  },
  {
    id: 'risk-safety-considerations',
    category: 'Risk / Safety Considerations',
    title: 'Risk and safety planning considerations',
    overview:
      'Risk and safety considerations may be relevant when clients report elevated distress, crisis history, acute stressors, or changing protective factors.',
    commonTherapyTargets: [
      'Clarify current risk concerns and protective factors',
      'Increase reliability of individualized safety steps',
      'Improve communication pathways for elevated-risk periods',
    ],
    possibleInterventions: [
      'Collaborative safety planning and means-safety discussion as appropriate',
      'Crisis support mapping and emergency contact rehearsal',
      'Frequent check-ins on warning signs and coping sequence use',
    ],
    therapistPrompts: [
      'What warning signs suggest safety supports are needed quickly?',
      'What steps feel most realistic if distress sharply increases?',
      'Who can be contacted for immediate support if needed?',
    ],
    documentationPhrases: [
      'Risk and safety factors were reviewed, including warning signs and supports.',
      'Client and therapist updated a collaborative safety response plan.',
      'Protective factors and follow-up steps were documented for continuity.',
    ],
    treatmentPlanIdeas: [
      'Maintain and review an individualized safety plan regularly.',
      'Track warning signs and response actions during high-risk intervals.',
      'Strengthen use of protective supports and crisis resources.',
    ],
  },
]


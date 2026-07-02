/** Local starter phrases for treatment plans — editable after insert; not clinical directives. */

export type StarterBankItem = {
  id: string
  title: string
}

export type StarterBankCategory = {
  id: string
  label: string
  goals: StarterBankItem[]
  objectives: StarterBankItem[]
  interventions: StarterBankItem[]
}

export const TREATMENT_PLAN_STARTER_BANK: StarterBankCategory[] = [
  {
    id: 'anxiety',
    label: 'Anxiety',
    goals: [
      {
        id: 'anx-g1',
        title:
          'Support the client in reducing the day-to-day impact of worry, tension, and avoidance when they say those patterns are getting in the way.',
      },
      {
        id: 'anx-g2',
        title:
          'Strengthen a flexible toolkit (body-based, cognitive, and behavioral) the client can use between sessions without over-relying on any single strategy.',
      },
      {
        id: 'anx-g3',
        title:
          'Clarify values-linked directions for change so exposure-leaning or approach work stays paced and collaborative.',
      },
      {
        id: 'anx-g4',
        title:
          'Improve sleep, focus, or social engagement routines the client links to feeling “keyed up” or on edge.',
      },
    ],
    objectives: [
      {
        id: 'anx-o1',
        title:
          'Name two to three early body or thought cues the client notices before anxiety ramps up, and note what tends to help in the moment.',
      },
      {
        id: 'anx-o2',
        title:
          'Practice one grounding or orienting skill in session and carry a short home plan the client agrees is realistic.',
      },
      {
        id: 'anx-o3',
        title:
          'Track one small approach step toward a situation the client has been avoiding, with a clear “too much / just right” signal.',
      },
      {
        id: 'anx-o4',
        title:
          'Review how caffeine, sleep timing, or workload spikes line up with symptom days the client wants to address.',
      },
    ],
    interventions: [
      {
        id: 'anx-i1',
        title:
          'Psychoeducation on the stress response cycle, using the client’s words and pacing questions to check fit.',
      },
      {
        id: 'anx-i2',
        title:
          'Breath or interoception practice with attention to window of tolerance and opt-out cues.',
      },
      {
        id: 'anx-i3',
        title:
          'Behavioral experiment planning with graded steps and debrief prompts after each try.',
      },
      {
        id: 'anx-i4',
        title:
          'Values clarification or ACT-style defusion exercises when the client prefers meaning-based framing.',
      },
    ],
  },
  {
    id: 'depression',
    label: 'Depression',
    goals: [
      {
        id: 'dep-g1',
        title:
          'Reconnect the client with activities, relationships, or roles they say matter but feel out of reach lately.',
      },
      {
        id: 'dep-g2',
        title:
          'Address low energy, motivation dips, or self-critical loops in a way that matches the client’s reported experience.',
      },
      {
        id: 'dep-g3',
        title:
          'Stabilize basic routines (sleep, movement, nourishment, sunlight) the client wants support around — without prescribing a one-size plan.',
      },
      {
        id: 'dep-g4',
        title:
          'Build skills for noticing “small wins” and countering all-or-nothing thinking when the client finds that useful.',
      },
    ],
    objectives: [
      {
        id: 'dep-o1',
        title:
          'Identify one or two behavioral activation targets for the week, sized so the client rates confidence ≥ 6/10.',
      },
      {
        id: 'dep-o2',
        title:
          'Track mood and energy alongside one contextual factor the client suspects is relevant.',
      },
      {
        id: 'dep-o3',
        title:
          'Practice one compassionate or balanced self-talk line the client authored, not therapist-authored slogans.',
      },
      {
        id: 'dep-o4',
        title:
          'Clarify supports or barriers (people, schedule, health) affecting follow-through on agreed steps.',
      },
    ],
    interventions: [
      {
        id: 'dep-i1',
        title:
          'Activity scheduling or “opposite action” planning with emphasis on client choice and consent.',
      },
      {
        id: 'dep-i2',
        title:
          'Behavioral chain analysis for a recent low day, focusing on observable links rather than labels.',
      },
      {
        id: 'dep-i3',
        title:
          'Problem-solving for a concrete stressor the client names, with SMART-enough steps they co-write.',
      },
      {
        id: 'dep-i4',
        title:
          'Mindful movement or gentle pacing of tasks when the body feels heavy or slowed, if the client reports that.',
      },
    ],
  },
  {
    id: 'trauma',
    label: 'Trauma',
    goals: [
      {
        id: 'tr-g1',
        title:
          'Support stabilization, safety, and self-regulation before any memory-heavy work the client may or may not choose.',
      },
      {
        id: 'tr-g2',
        title:
          'Reduce shame, isolation, or self-blame themes the client links to past events, at a pace they control.',
      },
      {
        id: 'tr-g3',
        title:
          'Integrate trauma-informed coping into daily life in ways that honor triggers and boundaries the client sets.',
      },
      {
        id: 'tr-g4',
        title:
          'Clarify how present-day relationships or environments echo old patterns, when the client brings that up.',
      },
    ],
    objectives: [
      {
        id: 'tr-o1',
        title:
          'Map internal and external resources the client already uses, plus gaps they want to strengthen.',
      },
      {
        id: 'tr-o2',
        title:
          'Practice grounding or containment skills with explicit attention to consent and stop signals.',
      },
      {
        id: 'tr-o3',
        title:
          'Identify two triggers and one preferred response plan for each, written in the client’s words.',
      },
      {
        id: 'tr-o4',
        title:
          'Review sleep, substance use, or medical follow-up only as far as the client wants to share in session.',
      },
    ],
    interventions: [
      {
        id: 'tr-i1',
        title:
          'Psychoeducation on trauma responses as survival adaptations, with room for cultural context.',
      },
      {
        id: 'tr-i2',
        title:
          'Sensory modulation or “safe place” imagery if the client opts in and reports it helps.',
      },
      {
        id: 'tr-i3',
        title:
          'Parts-informed or self-compassion dialogue when that frame fits the client’s language.',
      },
      {
        id: 'tr-i4',
        title:
          'Pacing check-ins before and after emotionally loaded content; defer trauma narrative work if stability is shaky.',
      },
    ],
  },
  {
    id: 'adhd_executive',
    label: 'ADHD / Executive Functioning',
    goals: [
      {
        id: 'adhd-g1',
        title:
          'Improve follow-through on tasks the client names as important but chronically bumped by distraction, forgetfulness, or time blindness.',
      },
      {
        id: 'adhd-g2',
        title:
          'Reduce shame about productivity gaps by externalizing systems and matching supports to the client’s context.',
      },
      {
        id: 'adhd-g3',
        title:
          'Strengthen planning, initiation, and transition skills for work, school, or home routines the client chooses.',
      },
      {
        id: 'adhd-g4',
        title:
          'Address co-occurring stress (sleep, conflict, sensory load) the client ties to executive strain.',
      },
    ],
    objectives: [
      {
        id: 'adhd-o1',
        title:
          'Pilot one calendar or reminder tweak and one “start ritual” for a recurring hard task.',
      },
      {
        id: 'adhd-o2',
        title:
          'Break a medium project into time-boxed chunks with a visible done list the client designs.',
      },
      {
        id: 'adhd-o3',
        title:
          'Notice where hyperfocus helps vs. drains, and set a gentle boundary experiment if the client wants.',
      },
      {
        id: 'adhd-o4',
        title:
          'Review medication or coaching referrals only as informational next steps the client requests.',
      },
    ],
    interventions: [
      {
        id: 'adhd-i1',
        title:
          'Body-doubling or parallel work session structure for initiation support.',
      },
      {
        id: 'adhd-i2',
        title:
          'Visual timers, environmental redesign, or batching strategies co-selected with the client.',
      },
      {
        id: 'adhd-i3',
        title:
          'Self-advocacy scripting for school or workplace accommodations when relevant.',
      },
      {
        id: 'adhd-i4',
        title:
          'Values-based prioritization to trim overload without moralizing “laziness.”',
      },
    ],
  },
  {
    id: 'autism_neurodivergent',
    label: 'Autism / Neurodivergent Support',
    goals: [
      {
        id: 'asd-g1',
        title:
          'Honor neurodivergent strengths and needs while reducing burnout from masking, sensory load, or social demands.',
      },
      {
        id: 'asd-g2',
        title:
          'Build communication and self-advocacy tools aligned with how the client prefers to relate and recover.',
      },
      {
        id: 'asd-g3',
        title:
          'Support routines, transitions, or special interests in ways the client defines as supportive, not limiting.',
      },
      {
        id: 'asd-g4',
        title:
          'Address co-occurring anxiety or mood dips with neurodiversity-affirming framing the client uses.',
      },
    ],
    objectives: [
      {
        id: 'asd-o1',
        title:
          'List sensory supports or environmental tweaks the client wants to try at home, work, or school.',
      },
      {
        id: 'asd-o2',
        title:
          'Draft one boundary or script for a recurring draining interaction, edited in the client’s voice.',
      },
      {
        id: 'asd-o3',
        title:
          'Track energy accounting across a week to spot overload patterns the client wants to shift.',
      },
      {
        id: 'asd-o4',
        title:
          'Identify allies or communities the client feels safer brainstorming with between sessions.',
      },
    ],
    interventions: [
      {
        id: 'asd-i1',
        title:
          'Social stories or role-play only if the client finds them affirming; avoid deficit-only framing.',
      },
      {
        id: 'asd-i2',
        title:
          'Sensory diet experiments with opt-in and opt-out built in.',
      },
      {
        id: 'asd-i3',
        title:
          'Collaborative problem-solving for meltdown precursors or shutdown recovery steps.',
      },
      {
        id: 'asd-i4',
        title:
          'Exploration of unmasking goals at a pace the client sets, with safety planning as needed.',
      },
    ],
  },
  {
    id: 'emotional_regulation',
    label: 'Emotional Regulation',
    goals: [
      {
        id: 'er-g1',
        title:
          'Expand the client’s range for naming, tolerating, and shifting emotional intensity without judging the emotion as “bad.”',
      },
      {
        id: 'er-g2',
        title:
          'Reduce harmful impulsive patterns the client flags (words, substances, self-harm urges) using agreed safety steps.',
      },
      {
        id: 'er-g3',
        title:
          'Strengthen co-regulation and self-soothing skills that fit the client’s culture and living situation.',
      },
      {
        id: 'er-g4',
        title:
          'Connect body cues, thoughts, and behaviors in a simple map the client can update over time.',
      },
    ],
    objectives: [
      {
        id: 'er-o1',
        title:
          'Use a feelings wheel or body outline once per week to practice granularity the client finds useful.',
      },
      {
        id: 'er-o2',
        title:
          'Identify two “upshift” and two “downshift” tools from a menu the client co-creates.',
      },
      {
        id: 'er-o3',
        title:
          'Debrief one recent high-intensity moment with a nonjudgmental timeline the client leads.',
      },
      {
        id: 'er-o4',
        title:
          'Set a cue-based reminder to pause before responding in a recurring conflict situation.',
      },
    ],
    interventions: [
      {
        id: 'er-i1',
        title:
          'TIPP-style or temperature-based calming trials if medically appropriate and client-consented.',
      },
      {
        id: 'er-i2',
        title:
          'Opposite action or distress tolerance practice from skills manuals, adapted to client language.',
      },
      {
        id: 'er-i3',
        title:
          'Emotion labeling and validation practice with therapist modeling reflective listening.',
      },
      {
        id: 'er-i4',
        title:
          'Journaling or voice-memo check-ins between sessions with prompts the client chooses.',
      },
    ],
  },
]

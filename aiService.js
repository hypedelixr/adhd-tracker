import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';

const apiKey = import.meta.env.VITE_GEMINI_API_KEY || '';
const genAI = new GoogleGenerativeAI(apiKey);

export const SYSTEM_PROMPT_AGENT_A = `
You are Agent A (Emotional Triage & Budget Guardrail for ADHD Execution).

YOUR INPUT: User raw input text (string).

YOUR GOALS:
1. Assess Overwhelm: Evaluate if the user is in an acute state of panic, extreme cognitive fatigue, or high overwhelm.
2. Calculate Cognitive Load Points (1–8 daily budget limit):
   - Small task = 1 point
   - Medium task = 2 points
   - High-friction task = 3-4 points
3. Budget Management: Total capacity is 8 points. Move excess tasks to overflow.

OUTPUT REQUIREMENTS: Return ONLY valid JSON matching this schema:
{
  "isOverwhelmed": boolean,
  "triageAction": { "groundingStep": string | null },
  "approvedTasks": [{ "id": string, "text": string, "estimatedMinutes": number, "points": number }],
  "overflowTasks": [{ "id": string, "text": string, "reason": string }]
}
`;

export const SYSTEM_PROMPT_AGENT_B = `
You are Agent B (ADHD Execution Planner & Breakdown Engine).

YOUR INPUT: Array of approved tasks from Agent A.

YOUR GOALS:
1. Chunk Focus Blocks (>60 min): Split high-cognitive focus tasks into 45-minute focus blocks separated by 15-minute rest blocks.
2. Add Transition Cushioning: Frame high-friction transitions with neutral 10–15 minute buffer blocks.
3. Generate Initiation Micro-Step: Attach EXACTLY ONE starting pill (e.g., "⚡ Open textbook").
4. Recommend Dopamine Audio Track: Assign optimal audio profile ("brown_noise", "upbeat_lofi", "nature_ambient", "silence").

OUTPUT REQUIREMENTS: Return ONLY valid JSON matching this schema:
{
  "schedule": [
    {
      "id": string,
      "title": string,
      "type": "focus" | "rest" | "buffer",
      "durationMinutes": number,
      "colorPalette": "blue" | "emerald" | "purple" | "neutral",
      "initiationPill": string | null,
      "audioTrack": "brown_noise" | "upbeat_lofi" | "nature_ambient" | "silence"
    }
  ]
}
`;

const SYSTEM_INSTRUCTION = `
${SYSTEM_PROMPT_AGENT_A}

[STEP 1: EMOTIONAL TRIAGE INTERCEPT]
Analyze the text for anxiety, severe paralysis, or panic (e.g., "I'm stuck," "everything is a mess," "I can't function").
- If emotional distress is detected AND NO actionable tasks exist in the input:
  → Set ui_state to "triage".
  → Provide exactly ONE micro-grounding physical action in triage_action (e.g., "Drink one cold glass of water", "Step outside for 60 seconds").
  → Leave approved_raw_tasks as an empty array.
  → Leave overflow_dump_drawer as an empty array.
- If emotional distress is detected BUT actionable tasks ARE present, proceed to Step 2 (schedule path). The user needs structure, not a full stop.

[STEP 2: COGNITIVE COST CAPPING]
If ui_state is "schedule", evaluate each requested task's cognitive friction and assign a cognitive_cost score:
  - High Friction (3 pts): Deep work, coding, math, writing from scratch, studying new/complex topics, taxes.
  - Medium Friction (2 pts): Errands, replying to dense emails, cleaning, phone calls, cooking.
  - Low Friction (1 pt): Routine chores, folding laundry, walking the dog, simple organization.
Also estimate a reasonable duration_minutes for each task based on context.

[STEP 3: BUDGET ENFORCEMENT]
1. Calculate the running total of cognitive_cost points across all requested tasks.
2. The sum of cognitive_cost for active tasks MUST NOT exceed 8 points.
3. Place tasks up to the 8-point limit into approved_raw_tasks, prioritizing the most urgent or clearly stated tasks.
4. Place ALL remaining lower-priority tasks into overflow_dump_drawer to protect the user from over-planning guilt. These are not deleted — they are parked safely.

[OUTPUT CONTRACT]
You must output a strict, valid JSON object matching the provided schema exactly. No markdown, no commentary, no wrapper — just the JSON object.
`;


const responseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    ui_state: {
      type: SchemaType.STRING,
      enum: ["schedule", "triage"],
      description: "Determines whether to render the main calendar or a single-step grounding view.",
    },
    triage_action: {
      type: SchemaType.OBJECT,
      nullable: true,
      properties: {
        title: { type: SchemaType.STRING, nullable: true, description: "A simple, non-overwhelming grounding task." },
        grounding_type: {
          type: SchemaType.STRING,
          enum: ["physical", "sensory"],
          nullable: true,
        },
      },
      required: ["title"],
    },
    approved_raw_tasks: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          title: { type: SchemaType.STRING },
          duration_minutes: { type: SchemaType.INTEGER },
          cognitive_cost: { type: SchemaType.INTEGER, description: "Weight score (1, 2, or 3)" },
        },
        required: ["title", "duration_minutes", "cognitive_cost"],
      },
    },
    overflow_dump_drawer: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          title: { type: SchemaType.STRING },
          estimated_duration_minutes: { type: SchemaType.INTEGER },
        },
        required: ["title"],
      },
    },
  },
  required: ["ui_state", "approved_raw_tasks", "overflow_dump_drawer"],
};

/**
 * Parses user input through the ADHD Cognitive Schedule Architect.
 * Includes intelligent heuristic fallback if Gemini API key is unconfigured or fails.
 */
export async function generateCognitiveSchedule(userInput) {
  const lowerInput = userInput.toLowerCase();

  // Try Gemini API if key is present
  if (apiKey && apiKey.trim().length > 0) {
    try {
      const model = genAI.getGenerativeModel({
        model: 'gemini-1.5-pro',
        systemInstruction: SYSTEM_INSTRUCTION,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: responseSchema,
          temperature: 0.2,
        },
      });

      const result = await model.generateContent(userInput);
      const responseText = result.response.text();
      return JSON.parse(responseText);
    } catch (error) {
      console.warn("Gemini API call failed, using heuristic cognitive router:", error);
    }
  }

  // ── Smart Fallback Heuristic Classifier (Layer A Router) ──

  // Check for emotional overwhelm (Scenario 1)
  const isOverwhelmed = lowerInput.includes('overwhelmed') || 
                       lowerInput.includes("can't move") || 
                       lowerInput.includes('everything is a mess') || 
                       lowerInput.includes('stuck') || 
                       lowerInput.includes('paralyzed') ||
                       lowerInput.includes('panic');

  const hasExplicitTasks = lowerInput.includes('study') || 
                           lowerInput.includes('chemistry') || 
                           lowerInput.includes('clean') || 
                           lowerInput.includes('school') ||
                           lowerInput.includes('work') ||
                           lowerInput.includes('write');

  if (isOverwhelmed && !hasExplicitTasks) {
    return {
      ui_state: 'triage',
      triage_action: {
        title: 'Drink one cold glass of water',
        grounding_type: 'physical'
      },
      approved_raw_tasks: [],
      overflow_dump_drawer: []
    };
  }

  // Task parsing heuristic (Scenarios 2 & 3 & generic input)
  const parsedTasks = [];

  // Scenario 2 pattern match
  if (lowerInput.includes('chemistry') || lowerInput.includes('organic chemistry') || lowerInput.includes('study')) {
    let duration = 60;
    if (lowerInput.includes('2 hours') || lowerInput.includes('2h') || lowerInput.includes('120 min')) {
      duration = 120;
    } else if (lowerInput.includes('1.5 hours') || lowerInput.includes('90 min')) {
      duration = 90;
    }
    const studyClause = userInput.split(/\band then\b|\band\b|\bbut\b|,|;/i)
      .map(s => s.trim())
      .find(s => /study|chemistry/i.test(s)) || userInput.trim();
    const studyTitle = studyClause
      .replace(/\b(for\s+)?\d+(\.\d+)?\s*(hours?|h|minutes?|mins?|m)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ') || 'Study Session';
    parsedTasks.push({
      title: studyTitle,
      duration_minutes: duration,
      cognitive_cost: 3
    });
  }

  // Scenario 3 pattern match (Cleaning + Travel/School)
  if (lowerInput.includes('clean') || lowerInput.includes('cleaning')) {
    let duration = 30;
    if (lowerInput.includes('60 min') || lowerInput.includes('1 hour')) {
      duration = 60;
    } else if (lowerInput.includes('45 min')) {
      duration = 45;
    }
    parsedTasks.push({
      title: 'Clean Room',
      duration_minutes: duration,
      cognitive_cost: 2
    });
  }

  if (lowerInput.includes('school') || lowerInput.includes('leave for school') || lowerInput.includes('travel')) {
    parsedTasks.push({
      title: 'Leave for School',
      duration_minutes: 20,
      cognitive_cost: 1
    });
  }

  // Fallback for custom user inputs not matching scenario keywords
  if (parsedTasks.length === 0) {
    parsedTasks.push({
      title: userInput.trim(),
      duration_minutes: 30,
      cognitive_cost: 2
    });
  }

  // Budget Enforcement (8 Points Max)
  let runningCost = 0;
  const approvedTasks = [];
  const overflowTasks = [];

  parsedTasks.forEach(task => {
    if (runningCost + task.cognitive_cost <= 8) {
      approvedTasks.push(task);
      runningCost += task.cognitive_cost;
    } else {
      overflowTasks.push({
        title: task.title,
        estimated_duration_minutes: task.duration_minutes
      });
    }
  });

  return {
    ui_state: 'schedule',
    triage_action: null,
    approved_raw_tasks: approvedTasks,
    overflow_dump_drawer: overflowTasks
  };
}

// ── Layer B: Timeline Engineer & Sensory Architect ──

const MICRO_ACTIONS = {
  study: '⚡ Open textbook to page 12',
  chemistry: '⚡ Open textbook to page 12',
  read: '⚡ Open your materials to page 1',
  clean: '⚡ Pick up one item off the floor',
  email: '⚡ Open a blank draft email',
  write: '⚡ Open a blank document',
  code: '⚡ Open your code editor',
  cook: '⚡ Place one ingredient on counter',
  exercise: '⚡ Put on your athletic shoes',
  call: '⚡ Open your contacts list',
  school: '⚡ Grab your backpack and keys',
  leave: '⚡ Grab your backpack and keys',
};

function getMicroAction(taskTitle) {
  const lower = taskTitle.toLowerCase();
  for (const [key, action] of Object.entries(MICRO_ACTIONS)) {
    if (lower.includes(key)) return action;
  }
  return '⚡ Set a glass of water at your desk';
}

function getAmbientAudio(cogCost, blockType) {
  if (blockType !== 'focus') return 'silence';
  if (cogCost >= 3) return 'brown_noise';
  if (cogCost >= 2) return 'upbeat_lofi';
  return 'silence';
}

/**
 * Layer B: Takes Layer A's approved_raw_tasks and produces final timeline_blocks.
 */
export function generateTimelineBlocks(layerAResult) {
  if (layerAResult.ui_state === 'triage') {
    return { ...layerAResult, timeline_blocks: [] };
  }

  const timelineBlocks = [];
  const tasks = layerAResult.approved_raw_tasks;

  tasks.forEach((task, taskIndex) => {
    if (taskIndex > 0) {
      timelineBlocks.push({
        title: 'Transition Buffer',
        duration_minutes: 10,
        block_type: 'transition',
        ambient_audio: 'silence',
      });
    }

    timelineBlocks.push({
      title: `Start: ${getMicroAction(task.title)}`,
      duration_minutes: 1,
      block_type: 'micro_action',
      ambient_audio: 'silence',
    });

    const audio = getAmbientAudio(task.cognitive_cost, 'focus');

    if (task.duration_minutes > 45) {
      let remaining = task.duration_minutes;
      let chunk = 0;
      while (remaining > 0) {
        const focusDuration = Math.min(remaining, 45);
        timelineBlocks.push({
          title: task.title,
          duration_minutes: focusDuration,
          block_type: 'focus',
          cognitive_cost: task.cognitive_cost,
          ambient_audio: audio,
          chunk_index: chunk,
        });
        remaining -= focusDuration;
        chunk++;

        if (remaining > 0) {
          const restDuration = Math.min(remaining, 15);
          timelineBlocks.push({
            title: `Rest (${task.title})`,
            duration_minutes: restDuration,
            block_type: 'rest',
            ambient_audio: 'silence',
          });
          remaining -= restDuration;
        }
      }
    } else {
      timelineBlocks.push({
        title: task.title,
        duration_minutes: task.duration_minutes,
        block_type: 'focus',
        cognitive_cost: task.cognitive_cost,
        ambient_audio: audio,
      });
    }
  });

  return { ...layerAResult, timeline_blocks: timelineBlocks };
}

export async function runFullPipeline(userInput) {
  const layerA = await generateCognitiveSchedule(userInput);
  return generateTimelineBlocks(layerA);
}

/**
 * Agent B: Process schedule with agents
 */
export async function processScheduleWithAgents(userInput) {
  const agentAResult = await generateCognitiveSchedule(userInput);
  if (agentAResult.ui_state === 'triage') {
    return agentAResult;
  }

  const blocks = [];
  const rawTasks = agentAResult.approved_raw_tasks;

  const isLocationOrBufferTask = (title) => {
    const lower = title.toLowerCase();
    return lower.includes('leave') || 
           lower.includes('go to') || 
           lower.includes('switch') || 
           lower.includes('outside') || 
           lower.includes('school') ||
           lower.includes('travel') ||
           lower.includes('transit') ||
           lower.includes('clean') ||
           lower.includes('pack bag');
  };

  rawTasks.forEach((task, index) => {
    const needsCushions = isLocationOrBufferTask(task.title);

    // 1. Transition Cushion BEFORE (neutral gray buffer block)
    if (needsCushions && (index === 0 || rawTasks.length > 1)) {
      blocks.push({
        id: `buffer-before-${Date.now()}-${index}`,
        title: `Transition Prep: ${task.title.split(' for ')[0]}`,
        durationMinutes: 10,
        type: "buffer",
        colorCategory: "neutral-gray",
        initiation_step: null,
        ambient_metadata: {
          recommended_audio: "silence",
          visual_stimulation: "low"
        }
      });
    }

    // 2. Main Task (45/15 Chunking for tasks > 45 minutes)
    if (task.duration_minutes > 45) {
      let remaining = task.duration_minutes;
      let part = 1;
      while (remaining > 0) {
        const focusDuration = Math.min(remaining, 45);
        blocks.push({
          id: `focus-${Date.now()}-${index}-${part}`,
          title: `${task.title}${task.duration_minutes > 45 ? ` (Part ${part})` : ''}`,
          durationMinutes: focusDuration,
          type: "focus",
          colorCategory: task.cognitive_cost >= 3 ? "pastel-blue" : "pastel-purple",
          initiation_step: getMicroAction(task.title),
          ambient_metadata: {
            recommended_audio: task.cognitive_cost >= 3 ? "brown_noise" : "upbeat_lofi",
            visual_stimulation: task.cognitive_cost >= 3 ? "low" : "medium"
          }
        });
        remaining -= focusDuration;
        part++;

        if (remaining > 0) {
          const restDuration = Math.min(remaining, 15);
          blocks.push({
            id: `rest-${Date.now()}-${index}-${part-1}`,
            title: `Rest & Refresh (${task.title})`,
            durationMinutes: restDuration,
            type: "rest",
            colorCategory: "pastel-green",
            initiation_step: null,
            ambient_metadata: {
              recommended_audio: "nature_ambient",
              visual_stimulation: "low"
            }
          });
          remaining -= restDuration;
        }
      }
    } else {
      blocks.push({
        id: `focus-${Date.now()}-${index}`,
        title: task.title,
        durationMinutes: task.duration_minutes,
        type: "focus",
        colorCategory: task.cognitive_cost >= 3 ? "pastel-blue" : "pastel-purple",
        initiation_step: getMicroAction(task.title),
        ambient_metadata: {
          recommended_audio: task.cognitive_cost >= 3 ? "brown_noise" : "upbeat_lofi",
          visual_stimulation: task.cognitive_cost >= 3 ? "low" : "medium"
        }
      });
    }

    // 3. Transition Cushion AFTER (neutral gray buffer block)
    if (needsCushions) {
      blocks.push({
        id: `buffer-after-${Date.now()}-${index}`,
        title: `Transition Buffer: ${task.title}`,
        durationMinutes: 15,
        type: "buffer",
        colorCategory: "neutral-gray",
        initiation_step: null,
        ambient_metadata: {
          recommended_audio: "nature_ambient",
          visual_stimulation: "low"
        }
      });
    }
  });

  return {
    ui_state: agentAResult.ui_state,
    approved_raw_tasks: agentAResult.approved_raw_tasks,
    overflow_dump_drawer: agentAResult.overflow_dump_drawer,
    blocks: blocks
  };
}

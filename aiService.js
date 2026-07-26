import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';

const apiKey = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_GEMINI_API_KEY : '') || '';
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

YOUR INPUT: Array of approved tasks from Agent A or raw user voice prompt.

YOUR GOALS:
1. Intent Summarization & Task Extraction: Raw, ramble-heavy input transcripts must NEVER be used directly as task titles. Distill input into concise, professional action-phrase task summaries (2-5 words max, e.g., "Rest / Cold Care", "Maths Study", "Write Chemistry Record"). Strip all meta-commentary, pleasantries, filler phrases, and raw speech artifacts.
2. Chunk Focus Blocks (>45 min): Split high-cognitive focus tasks into 45-minute focus blocks separated by 15-minute rest blocks.
   CRITICAL RULE: The total combined duration of focus blocks + rest blocks MUST fill the full requested time range/duration.
   Example: "5:30 to 8:00 pm" (150 min total range) → Focus Part 1 (45m, 5:30-6:15), Rest (15m, 6:15-6:30), Focus Part 2 (45m, 6:30-7:15), Rest (15m, 7:15-7:30), Focus Part 3 (30m, 7:30-8:00).
3. Dynamic Start Time & Time Range Parsing: Parse explicit start and end time ranges (e.g., "5:30 to 8:00 pm", "from 5:30pm to 8pm", "starting at 6pm", "after like 6:00 p.m."). Extract start time (e.g., 5:30 PM, 6:00 PM) and total duration (e.g., 150 minutes, 120 minutes). Parse these strictly as TIME PARAMETERS for the main task—NOT as part of the task title.
4. Clean Task Titles: Summarize tasks into clean action phrases (2-5 words max). Strip all conversational fillers ("hey can you", "uh like", "ok so like"), time phrases, and range words ("to 8:00 pm", "from 5:30", "after like 6:00 p.m.") from task titles. Never include target end times or filler phrases inside task titles. Task titles must cleanly be "Rest / Cold Care (Part 1)", "Maths Study (Part 1)", "Write Chemistry Record (Part 1)", etc.
5. Add Transition Cushioning: Frame high-friction transitions with neutral 10–15 minute buffer blocks.
6. Generate Initiation Micro-Step: Attach EXACTLY ONE starting pill (e.g., "⚡ Open textbook").
7. Recommend Dopamine Audio Track: Assign optimal audio profile ("brown_noise", "upbeat_lofi", "nature_ambient", "silence").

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
function extractTimeRange(input) {
  const lower = input.toLowerCase();
  const rangeMatch = lower.match(/(?:from\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|-|until|till)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (rangeMatch) {
    let h1 = parseInt(rangeMatch[1], 10);
    const m1 = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : 0;
    let ampm1 = rangeMatch[3] ? rangeMatch[3].toLowerCase() : null;

    let h2 = parseInt(rangeMatch[4], 10);
    const m2 = rangeMatch[5] ? parseInt(rangeMatch[5], 10) : 0;
    let ampm2 = rangeMatch[6] ? rangeMatch[6].toLowerCase() : null;

    if (!ampm2 && !ampm1) {
      if (/pm/i.test(lower)) ampm2 = 'pm';
      else if (/am/i.test(lower)) ampm2 = 'am';
    }

    if (!ampm1 && ampm2) {
      if (ampm2 === 'pm') {
        if (h1 < 12 && (h1 < h2 || (h1 === h2 && m1 <= m2))) {
          ampm1 = 'pm';
        } else if (h1 >= 8 && h1 < 12) {
          ampm1 = 'am';
        } else {
          ampm1 = 'pm';
        }
      } else {
        ampm1 = ampm2;
      }
    }

    if (!ampm2 && ampm1) {
      ampm2 = ampm1;
    }

    if (ampm1 === 'pm' && h1 < 12) h1 += 12;
    else if (ampm1 === 'am' && h1 === 12) h1 = 0;
    else if (!ampm1 && h1 >= 1 && h1 <= 7) h1 += 12;

    if (ampm2 === 'pm' && h2 < 12) h2 += 12;
    else if (ampm2 === 'am' && h2 === 12) h2 = 0;
    else if (!ampm2 && h2 >= 1 && h2 <= 7) h2 += 12;

    const startMins = h1 * 60 + m1;
    const endMins = h2 * 60 + m2;

    if (endMins > startMins) {
      return {
        startMinsRelativeTo8AM: startMins - (8 * 60),
        durationMinutes: endMins - startMins
      };
    }
  }
  return null;
}

function extractDuration(input) {
  const range = extractTimeRange(input);
  if (range) {
    return range.durationMinutes;
  }
  const lower = input.toLowerCase();
  const hourMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h\b)/);
  if (hourMatch) {
    return Math.round(parseFloat(hourMatch[1]) * 60);
  }
  const minMatch = lower.match(/(\d+)\s*(?:minutes?|mins?|min|m\b)/);
  if (minMatch) {
    return parseInt(minMatch[1], 10);
  }
  return null;
}

function extractStartTime(input) {
  const range = extractTimeRange(input);
  if (range) {
    return range.startMinsRelativeTo8AM;
  }
  const lower = input.toLowerCase();
  
  // Clean duration expressions first so "for 3 hours" isn't misparsed as 3:00 PM
  const cleaned = lower.replace(/\b(?:for\s+)?\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|min|m)\b/g, '');

  const timeMatch = cleaned.match(/(?:from|at|around|after(?:\s+like)?|starting(?:\s+at)?|(?:and\s+)?set\s+(?:it\s+)?for)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|p\.m\.|a\.m\.)?/i) ||
                    cleaned.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|p\.m\.|a\.m\.)\b/i);

  if (timeMatch) {
    let hour = parseInt(timeMatch[1], 10);
    const min = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
    let ampm = timeMatch[3] ? timeMatch[3].toLowerCase() : null;

    if (!ampm) {
      if (/pm|p\.m\.|onwards/i.test(cleaned)) ampm = 'pm';
      else if (/am|a\.m\./i.test(cleaned)) ampm = 'am';
    } else {
      if (ampm.includes('p')) ampm = 'pm';
      else if (ampm.includes('a')) ampm = 'am';
    }

    if (ampm === 'pm' && hour < 12) {
      hour += 12;
    } else if (ampm === 'am' && hour === 12) {
      hour = 0;
    } else if (!ampm && hour >= 1 && hour <= 7) {
      hour += 12;
    }

    const totalMinsFromMidnight = hour * 60 + min;
    const startTotal = 8 * 60; // 8:00 AM baseline
    return totalMinsFromMidnight - startTotal;
  }
  return null;
}

function cleanTitle(clause) {
  const lower = clause.toLowerCase();
  if (lower.includes('cold') || lower.includes('sick') || lower.includes('fever') || lower.includes('illness')) {
    return 'Rest / Cold Care';
  }

  let title = clause
    .replace(/\b(?:from\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm|p\.m\.|a\.m\.)?\s*(?:to|-|until|till)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|p\.m\.|a\.m\.)?\b/gi, '')
    .replace(/\b(?:from|at|around|after(?:\s+like)?|starting(?:\s+at)?|(?:and\s+)?set\s+(?:it\s+)?for|for|to|until|till)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|p\.m\.|a\.m\.)?\s*(?:onwards)?\b/gi, '')
    .replace(/\bonwards\b/gi, '')
    .replace(/\b(?:for\s+)?\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|min|m)\s*(?:of)?\b/gi, '')
    .replace(/\b(?:uh|um|like|hey|please|can you|could you|would you|i think|maybe|ok so|so like|ok|so)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  title = title.replace(/^(?:hey\s+|uh\s+|um\s+|like\s+|ok\s+|so\s+|ok\s+so\s+|so\s+like\s+)*(?:can\s+you\s+|could\s+you\s+|would\s+you\s+)*(?:put\s+in\s+like\s+|put\s+in\s+|put\s+|schedule\s+like\s+|schedule\s+|add\s+)*(?:like\s+)*/i, '');
  title = title.replace(/^(?:i\s+have\s+some\s+work\s+to\s+do\s+for|i\s+have\s+work\s+to\s+do\s+for|work\s+to\s+do\s+for|i\s+want\s+to\s+|i\s+need\s+to\s+|i\s+think\s+i\s+need\s+to\s+|i\s+think\s+i\s+need\s+to\s+do\s+|maybe\s+put\s+in\s+|maybe\s+put\s+|maybe\s+)*\s*/i, '');
  title = title.replace(/^(?:and then|then|and|of|for|switch to|to|i have to|have to|i need to|need to|i want to|want to|start)\s+/i, '');
  title = title.replace(/\s+(?:and then|then|and|for|of|from|at|around|after|starting|to|until|till|like)$/i, '');
  title = title.replace(/\s+/g, ' ').trim();
  if (!title) return '';
  return title
    .split(' ')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function rescueDaySchedule(blocks, completedBlockIds = new Set(), currentMinutesFromStart = 0) {
  const completedIds = completedBlockIds instanceof Set ? completedBlockIds : new Set(completedBlockIds);
  const incompleteBlocks = blocks.filter(b => !completedIds.has(b.id));
  const completedBlocks = blocks.filter(b => completedIds.has(b.id));

  if (incompleteBlocks.length === 0) return blocks;

  let nextStartMins = currentMinutesFromStart;
  incompleteBlocks.sort((a, b) => a.startMinutes - b.startMinutes);

  const minutesToTimeString = (mins) => {
    const totalMins = 8 * 60 + mins;
    const hours24 = Math.floor(totalMins / 60) % 24;
    const minutes = totalMins % 60;
    const ampm = hours24 >= 12 ? 'PM' : 'AM';
    const displayHour = hours24 % 12 === 0 ? 12 : hours24 % 12;
    const displayMinutes = minutes.toString().padStart(2, '0');
    return `${displayHour}:${displayMinutes} ${ampm}`;
  };

  const rescheduledIncomplete = incompleteBlocks.map(b => {
    const updated = {
      ...b,
      startMinutes: nextStartMins,
      startTime: minutesToTimeString(nextStartMins)
    };
    nextStartMins += (b.durationMinutes || b.duration || 30);
    return updated;
  });

  const newBlocks = [...completedBlocks, ...rescheduledIncomplete];
  newBlocks.sort((a, b) => a.startMinutes - b.startMinutes);
  return newBlocks;
}

function getContinuationMicroAction(taskTitle, part) {
  const lower = taskTitle.toLowerCase();
  if (lower.includes('exercise')) {
    return `⚡ Resume exercise set ${part}`;
  }
  if (lower.includes('math') || lower.includes('maths')) {
    return `⚡ Open maths notebook`;
  }
  if (lower.includes('chemistry') || lower.includes('study')) {
    return `⚡ Resume studying Part ${part}`;
  }
  return `⚡ Resume ${taskTitle} (Part ${part})`;
}

function isEmotionalClause(clause) {
  const lower = clause.toLowerCase();
  if (lower.includes('overwhelmed') || 
      lower.includes("can't move") || 
      lower.includes('everything is a mess') || 
      lower.includes('stuck') || 
      lower.includes('paralyzed') ||
      lower.includes('panic') ||
      lower.includes('anxious') ||
      lower.includes('tired') ||
      lower.includes('stressed')) {
    if (!/study|chemistry|clean|school|work|write|code|read|exercise|math/i.test(lower)) {
      return true;
    }
  }
  return false;
}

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
                           lowerInput.includes('write') ||
                           lowerInput.includes('math') ||
                           lowerInput.includes('maths') ||
                           lowerInput.includes('exercise');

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
  const clauses = userInput.split(/\band then\b|\band\b|\bbut\b|,|;/i)
    .map(s => s.trim())
    .filter(s => s.length > 0);

  clauses.forEach(clause => {
    if (isEmotionalClause(clause)) {
      return;
    }

    const lower = clause.toLowerCase();
    let duration = extractDuration(clause);
    let title = cleanTitle(clause);
    let cognitiveCost = 2; // default

    if (lower.includes('chemistry') || lower.includes('organic chemistry') || lower.includes('study') || lower.includes('math') || lower.includes('maths')) {
      if (!duration) duration = 60;
      if (!title) title = 'Study Session';
      cognitiveCost = 3;
      parsedTasks.push({ title, duration_minutes: duration, cognitive_cost: cognitiveCost });
    } else if (lower.includes('clean') || lower.includes('cleaning')) {
      if (!duration) duration = 30;
      if (!title) title = 'Clean Room';
      cognitiveCost = 2;
      parsedTasks.push({ title, duration_minutes: duration, cognitive_cost: cognitiveCost });
    } else if (lower.includes('school') || lower.includes('leave') || lower.includes('travel')) {
      if (!duration) duration = 20;
      if (!title) title = 'Leave for School';
      cognitiveCost = 1;
      parsedTasks.push({ title, duration_minutes: duration, cognitive_cost: cognitiveCost });
    } else {
      if (title) {
        if (!duration) duration = 30;
        parsedTasks.push({ title, duration_minutes: duration, cognitive_cost: cognitiveCost });
      }
    }
  });

  // Fallback for custom user inputs not matching scenario keywords
  if (parsedTasks.length === 0) {
    let duration = extractDuration(userInput) || 30;
    let title = cleanTitle(userInput) || 'Custom Task';
    parsedTasks.push({
      title: title,
      duration_minutes: duration,
      cognitive_cost: 2
    });
  }

  // Budget Enforcement (8 Points Max with Dynamic Adjustment)
  let totalCost = parsedTasks.reduce((sum, t) => sum + t.cognitive_cost, 0);
  if (totalCost > 8) {
    parsedTasks.forEach(task => {
      task.cognitive_cost = Math.max(1, Math.floor(task.cognitive_cost * 8 / totalCost));
    });
    // Check if the total is still > 8. If so, decrement until <= 8
    let newTotal = parsedTasks.reduce((sum, t) => sum + t.cognitive_cost, 0);
    if (newTotal > 8) {
      while (newTotal > 8) {
        let reducedAny = false;
        for (let i = 0; i < parsedTasks.length; i++) {
          if (parsedTasks[i].cognitive_cost > 1) {
            parsedTasks[i].cognitive_cost--;
            newTotal--;
            reducedAny = true;
            if (newTotal <= 8) break;
          }
        }
        if (!reducedAny) break;
      }
    }
  }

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

  const requestedStart = extractStartTime(userInput);

  return {
    ui_state: 'schedule',
    triage_action: null,
    approved_raw_tasks: approvedTasks,
    overflow_dump_drawer: overflowTasks,
    requested_start_minutes: requestedStart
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
            title: 'Rest & Refresh',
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
          title: `${task.title} (Part ${part})`,
          durationMinutes: focusDuration,
          type: "focus",
          colorCategory: task.cognitive_cost >= 3 ? "pastel-blue" : "pastel-purple",
          initiation_step: part === 1 ? getMicroAction(task.title) : getContinuationMicroAction(task.title, part),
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
            title: 'Rest & Refresh',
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
    requested_start_minutes: agentAResult.requested_start_minutes,
    blocks: blocks
  };
}

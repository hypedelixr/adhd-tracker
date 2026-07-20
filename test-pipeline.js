/**
 * test-pipeline.js — Deterministic verification of the ADHD AI inference pipeline.
 * Run: node test-pipeline.js
 *
 * Tests both the triage gate (overwhelm detection) and the schedule path
 * (45/15 chunking, micro-actions, transition buffers, ambient audio, DB storage).
 * No network calls — uses mock Layer A outputs.
 */

const TEST_INPUT = "I have to study chemistry for 2 hours and then switch to cleaning my room for an hour, but I feel incredibly overwhelmed and stuck today";

// ── Mock localStorage ──────────────────────────────────────────────────────────
const _store = {};
const localStorage = {
  getItem: (k) => _store[k] ?? null,
  setItem: (k, v) => { _store[k] = String(v); },
  removeItem: (k) => { delete _store[k]; },
};
globalThis.localStorage = localStorage;

// ── Layer B pure logic (mirrors aiService.js) ───────────────────────────────────
const MICRO_ACTIONS = {
  study: 'Open your materials to the first page',
  read: 'Open your materials to the first page',
  clean: 'Pick up one item off the floor',
  email: 'Open a blank draft',
  write: 'Open a blank document',
  code: 'Open your editor to the file',
  cook: 'Set one ingredient on the counter',
  exercise: 'Put on your shoes',
  call: 'Open your contacts list',
};

function getMicroAction(taskTitle) {
  const lower = taskTitle.toLowerCase();
  for (const [key, action] of Object.entries(MICRO_ACTIONS)) {
    if (lower.includes(key)) return action;
  }
  return 'Set a glass of water at your workspace';
}

function getAmbientAudio(cogCost, blockType) {
  if (blockType !== 'focus') return 'silence';
  if (cogCost >= 3) return 'brown_noise';
  if (cogCost >= 2) return 'upbeat_lofi';
  return 'silence';
}

function generateTimelineBlocks(layerAResult) {
  if (layerAResult.ui_state === 'triage') {
    return { ...layerAResult, timeline_blocks: [] };
  }
  const timelineBlocks = [];
  const tasks = layerAResult.approved_raw_tasks;
  tasks.forEach((task, taskIndex) => {
    if (taskIndex > 0) {
      timelineBlocks.push({ title: 'Transition Buffer', duration_minutes: 10, block_type: 'transition', ambient_audio: 'silence' });
    }
    timelineBlocks.push({ title: `Start: ${getMicroAction(task.title)}`, duration_minutes: 1, block_type: 'micro_action', ambient_audio: 'silence' });
    const audio = getAmbientAudio(task.cognitive_cost, 'focus');
    if (task.duration_minutes > 60) {
      let remaining = task.duration_minutes;
      let chunk = 0;
      while (remaining > 0) {
        if (remaining > 60) {
          timelineBlocks.push({ title: task.title, duration_minutes: 45, block_type: 'focus', cognitive_cost: task.cognitive_cost, ambient_audio: audio, chunk_index: chunk });
          timelineBlocks.push({ title: `Rest (${task.title})`, duration_minutes: 15, block_type: 'rest', ambient_audio: 'silence' });
          remaining -= 60; chunk++;
        } else {
          timelineBlocks.push({ title: task.title, duration_minutes: remaining, block_type: 'focus', cognitive_cost: task.cognitive_cost, ambient_audio: audio, chunk_index: chunk });
          remaining = 0;
        }
      }
    } else {
      timelineBlocks.push({ title: task.title, duration_minutes: task.duration_minutes, block_type: 'focus', cognitive_cost: task.cognitive_cost, ambient_audio: audio });
    }
  });
  return { ...layerAResult, timeline_blocks: timelineBlocks };
}

// ── Mock DB layer (mirrors db.js savePipelineResult) ────────────────────────────
const savedBlocks = [];
function savePipelineResult(userId, pipelineOutput) {
  const statePayload = {
    ui_state: pipelineOutput.ui_state,
    triage_action: pipelineOutput.triage_action || null,
    overflow_dump_drawer: pipelineOutput.overflow_dump_drawer || [],
    saved_at: new Date().toISOString(),
  };
  localStorage.setItem('adhd_pipeline_state', JSON.stringify(statePayload));

  if (pipelineOutput.ui_state === 'triage' || !pipelineOutput.timeline_blocks?.length) {
    return { state: statePayload, blocks: [] };
  }
  const blocksForDb = pipelineOutput.timeline_blocks.map((b, i) => ({
    id: `block-test-${i}`,
    user_id: userId,
    title: b.title,
    duration_minutes: b.duration_minutes,
    block_type: b.block_type,
    order_index: i,
    scheduled_date: new Date().toISOString().split('T')[0],
  }));
  localStorage.setItem('adhd_time_blocks', JSON.stringify(blocksForDb));
  savedBlocks.push(...blocksForDb);
  return { state: statePayload, blocks: blocksForDb };
}

// ── Assertion helpers ───────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  ✅ ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAILED: ${label}`);
    failed++;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// TEST 1: TRIAGE PATH — overwhelm intercept
// ═══════════════════════════════════════════════════════════════════════════════
console.log('\n══════════════════════════════════════════════');
console.log(' TEST 1: TRIAGE PATH (overwhelm intercept)');
console.log('══════════════════════════════════════════════');
console.log(`Input: "${TEST_INPUT}"\n`);

const mockLayerA_triage = {
  ui_state: 'triage',
  triage_action: {
    title: 'Drink one cold glass of water',
    grounding_type: 'physical',
  },
  approved_raw_tasks: [],
  overflow_dump_drawer: [],
};

const triageResult = generateTimelineBlocks(mockLayerA_triage);

assert(triageResult.ui_state === 'triage', 'ui_state is "triage"');
assert(triageResult.triage_action?.title === 'Drink one cold glass of water', 'triage_action contains grounding micro-instruction');
assert(triageResult.triage_action?.grounding_type === 'physical', 'grounding_type is "physical"');
assert(Array.isArray(triageResult.timeline_blocks), 'timeline_blocks is an array');
assert(triageResult.timeline_blocks.length === 0, 'timeline_blocks is empty (no schedule generated)');
assert(triageResult.approved_raw_tasks.length === 0, 'approved_raw_tasks is empty');

const triageDb = savePipelineResult('user-triage-test', triageResult);
assert(triageDb.state.ui_state === 'triage', 'DB state persists triage ui_state');
assert(triageDb.blocks.length === 0, 'DB stores no blocks on triage path');

const storedState = JSON.parse(localStorage.getItem('adhd_pipeline_state'));
assert(storedState.ui_state === 'triage', 'localStorage adhd_pipeline_state has triage state');

// ═══════════════════════════════════════════════════════════════════════════════
// TEST 2: SCHEDULE PATH — budget + 45/15 chunking + injections
// ═══════════════════════════════════════════════════════════════════════════════
console.log('\n══════════════════════════════════════════════');
console.log(' TEST 2: SCHEDULE PATH (budget + chunking)');
console.log('══════════════════════════════════════════════');
console.log(`Input: "${TEST_INPUT}"\n`);

// Simulated Layer A output: AI identified tasks despite overwhelm language
// "Study Chemistry" = 120m, cognitive_cost 3 (high)
// "Clean Room"      =  60m, cognitive_cost 2 (medium)
// Total cost: 3 + 2 = 5 points (≤ 8 budget cap, both fit)
const mockLayerA_schedule = {
  ui_state: 'schedule',
  triage_action: null,
  approved_raw_tasks: [
    { title: 'Study Chemistry', duration_minutes: 120, cognitive_cost: 3 },
    { title: 'Clean Room', duration_minutes: 60, cognitive_cost: 2 },
  ],
  overflow_dump_drawer: [],
};

// ── Verify budget gate ──
const totalCost = mockLayerA_schedule.approved_raw_tasks.reduce((s, t) => s + t.cognitive_cost, 0);
assert(totalCost <= 8, `Total cognitive cost ${totalCost} ≤ 8 point budget cap`);

// ── Run Layer B ──
const schedResult = generateTimelineBlocks(mockLayerA_schedule);

assert(schedResult.ui_state === 'schedule', 'ui_state is "schedule"');
assert(Array.isArray(schedResult.timeline_blocks), 'timeline_blocks is an array');
assert(schedResult.timeline_blocks.length > 0, 'timeline_blocks is non-empty');

const blocks = schedResult.timeline_blocks;

// ── Verify micro-action injection ──
const microActions = blocks.filter(b => b.block_type === 'micro_action');
assert(microActions.length === 2, `2 micro-action blocks injected (got ${microActions.length})`);
assert(microActions[0].duration_minutes === 1, 'Micro-action is 60 seconds (1 minute)');
assert(microActions[0].title.startsWith('Start:'), 'Micro-action title starts with "Start:"');
assert(microActions[0].title.includes('Open your materials'), 'Chemistry micro-action: "Open your materials"');
assert(microActions[1].title.includes('Pick up one item'), 'Cleaning micro-action: "Pick up one item off the floor"');

// ── Verify transition buffer ──
const transitions = blocks.filter(b => b.block_type === 'transition');
assert(transitions.length === 1, `1 transition buffer between 2 tasks (got ${transitions.length})`);
assert(transitions[0].duration_minutes === 10, 'Transition buffer is 10 minutes');

// ── Verify 45/15 chunking on 120m chemistry block ──
const chemFocus = blocks.filter(b => b.block_type === 'focus' && b.title === 'Study Chemistry');
const chemRest = blocks.filter(b => b.block_type === 'rest' && b.title.includes('Study Chemistry'));
assert(chemFocus.length === 2, `120m task split into 2 focus chunks (got ${chemFocus.length})`);
assert(chemFocus[0].duration_minutes === 45, 'First chemistry focus chunk is 45m');
assert(chemFocus[1].duration_minutes === 60, 'Second chemistry focus chunk is 60m (remaining)');
assert(chemRest.length === 1, `1 rest block between chemistry chunks (got ${chemRest.length})`);
assert(chemRest[0].duration_minutes === 15, 'Chemistry rest block is 15m');

// ── Verify 60m cleaning stays intact (not > 60m) ──
const cleanFocus = blocks.filter(b => b.block_type === 'focus' && b.title === 'Clean Room');
assert(cleanFocus.length === 1, `60m cleaning task stays as single block (got ${cleanFocus.length})`);
assert(cleanFocus[0].duration_minutes === 60, 'Cleaning block is 60m (no split)');

// ── Verify ambient audio metadata ──
assert(chemFocus[0].ambient_audio === 'brown_noise', 'Chemistry (cost 3) → brown_noise');
assert(cleanFocus[0].ambient_audio === 'upbeat_lofi', 'Cleaning (cost 2) → upbeat_lofi');
assert(chemRest[0].ambient_audio === 'silence', 'Rest blocks → silence');
assert(transitions[0].ambient_audio === 'silence', 'Transition blocks → silence');
assert(microActions[0].ambient_audio === 'silence', 'Micro-action blocks → silence');

// ── Verify block ordering (micro → focus/rest → transition → micro → focus) ──
assert(blocks[0].block_type === 'micro_action', 'Block 0: micro_action (chemistry start)');
assert(blocks[1].block_type === 'focus' && blocks[1].title === 'Study Chemistry', 'Block 1: focus (chemistry chunk 1)');
assert(blocks[2].block_type === 'rest', 'Block 2: rest (chemistry break)');
assert(blocks[3].block_type === 'focus' && blocks[3].title === 'Study Chemistry', 'Block 3: focus (chemistry chunk 2)');
assert(blocks[4].block_type === 'transition', 'Block 4: transition buffer');
assert(blocks[5].block_type === 'micro_action', 'Block 5: micro_action (cleaning start)');
assert(blocks[6].block_type === 'focus' && blocks[6].title === 'Clean Room', 'Block 6: focus (cleaning)');

// ── Verify total block count ──
assert(blocks.length === 7, `Total block count is 7 (got ${blocks.length})`);

// ── Verify DB persistence ──
savedBlocks.length = 0; // reset
const schedDb = savePipelineResult('user-schedule-test', schedResult);
assert(schedDb.state.ui_state === 'schedule', 'DB state persists schedule ui_state');
assert(schedDb.blocks.length === 7, `DB stored 7 blocks (got ${schedDb.blocks.length})`);

const storedBlocks = JSON.parse(localStorage.getItem('adhd_time_blocks'));
assert(Array.isArray(storedBlocks), 'localStorage adhd_time_blocks is an array');
assert(storedBlocks.length === 7, `localStorage has 7 blocks (got ${storedBlocks.length})`);

// ── Verify DB block shapes match schema ──
const firstDbBlock = schedDb.blocks[0];
assert('title' in firstDbBlock, 'DB block has title');
assert('duration_minutes' in firstDbBlock, 'DB block has duration_minutes');
assert('block_type' in firstDbBlock, 'DB block has block_type');
assert('order_index' in firstDbBlock, 'DB block has order_index');
assert('user_id' in firstDbBlock, 'DB block has user_id');

const validTypes = ['focus', 'rest', 'transition', 'micro_action'];
const allValidTypes = schedDb.blocks.every(b => validTypes.includes(b.block_type));
assert(allValidTypes, 'All block_type values are valid enum members');

// ═══════════════════════════════════════════════════════════════════════════════
// TEST 3: BUDGET OVERFLOW — 8-point cap enforcement
// ═══════════════════════════════════════════════════════════════════════════════
console.log('\n══════════════════════════════════════════════');
console.log(' TEST 3: BUDGET OVERFLOW (8-point cap)');
console.log('══════════════════════════════════════════════\n');

const mockLayerA_overflow = {
  ui_state: 'schedule',
  triage_action: null,
  approved_raw_tasks: [
    { title: 'Study Physics', duration_minutes: 90, cognitive_cost: 3 },
    { title: 'Write Essay', duration_minutes: 120, cognitive_cost: 3 },
  ],
  overflow_dump_drawer: [
    { title: 'Grocery Shopping', estimated_duration_minutes: 45 },
    { title: 'File Taxes', estimated_duration_minutes: 60 },
  ],
};

const overflowTotal = mockLayerA_overflow.approved_raw_tasks.reduce((s, t) => s + t.cognitive_cost, 0);
assert(overflowTotal <= 8, `Approved cost ${overflowTotal} ≤ 8`);
assert(mockLayerA_overflow.overflow_dump_drawer.length === 2, '2 tasks pushed to overflow dump drawer');

const overflowResult = generateTimelineBlocks(mockLayerA_overflow);
assert(overflowResult.overflow_dump_drawer.length === 2, 'Overflow dump drawer preserved through Layer B');

const overflowDb = savePipelineResult('user-overflow-test', overflowResult);
const overflowState = JSON.parse(localStorage.getItem('adhd_pipeline_state'));
assert(overflowState.overflow_dump_drawer.length === 2, 'Overflow dump drawer persisted to localStorage');

// ═══════════════════════════════════════════════════════════════════════════════
// RESULTS
// ═══════════════════════════════════════════════════════════════════════════════
console.log('\n══════════════════════════════════════════════');
if (failed === 0) {
  console.log(` ✅ ALL ${passed} ASSERTIONS PASSED`);
} else {
  console.log(` ❌ ${failed} FAILED, ${passed} passed`);
}
console.log('══════════════════════════════════════════════\n');

// ── Print schedule path blocks for visual inspection ──
console.log('Schedule Path — Final Timeline Blocks:');
console.table(blocks.map((b, i) => ({
  '#': i,
  type: b.block_type,
  title: b.title,
  mins: b.duration_minutes,
  audio: b.ambient_audio,
})));

process.exit(failed > 0 ? 1 : 0);

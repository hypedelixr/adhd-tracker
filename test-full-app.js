import { processScheduleWithAgents, rescueDaySchedule } from './aiService.js';
import assert from 'assert';

function printCard(title, details) {
  console.log(`┌────────────────────────────────────────────────────────┐`);
  console.log(`│ TEST: ${title.padEnd(48)} │`);
  console.log(`├────────────────────────────────────────────────────────┤`);
  for (const line of details) {
    console.log(`│ ${line.padEnd(54)} │`);
  }
  console.log(`└────────────────────────────────────────────────────────┘\n`);
}

async function runMasterTestSuite() {
  console.log("\n=========================================================");
  console.log("   ADHD PLANNER - MASTER VERIFICATION TEST SUITE");
  console.log("=========================================================\n");

  let passed = 0;
  let failed = 0;

  // 1. Conversational Speech Summarization
  try {
    const prompt1 = "Ok so like I have some work to do for my cold after like 6:00 p.m.";
    const res1 = await processScheduleWithAgents(prompt1);

    assert.strictEqual(res1.ui_state, 'schedule', 'UI state should be schedule');
    assert.strictEqual(res1.requested_start_minutes, 600, 'Start time should be 6:00 PM (600 mins from 8 AM)');
    
    const approvedTitle = res1.approved_raw_tasks[0].title;
    assert.strictEqual(approvedTitle, 'Rest / Cold Care', 'Raw input should be distilled into clean action summary "Rest / Cold Care"');

    printCard("1. Conversational Speech Summarization", [
      `Input: "${prompt1}"`,
      `✓ Start Time: 6:00 PM (600 mins from 8 AM)`,
      `✓ Distilled Summary Title: "${approvedTitle}"`,
      `✓ PASS`
    ]);
    passed++;
  } catch (err) {
    console.error(`❌ TEST 1 FAILED: ${err.message}\n`);
    failed++;
  }

  // 2. Multi-Hour Duration Chunking
  try {
    const prompt2 = "Study maths for 3 hours starting at 5:00 pm";
    const res2 = await processScheduleWithAgents(prompt2);

    assert.strictEqual(res2.ui_state, 'schedule', 'UI state should be schedule');
    assert.strictEqual(res2.requested_start_minutes, 540, 'Start time should be 5:00 PM (540 mins from 8 AM)');
    assert.strictEqual(res2.approved_raw_tasks[0].duration_minutes, 180, 'Approved task duration should be 180 mins');

    const focusBlocks = res2.blocks.filter(b => b.type === 'focus');
    const restBlocks = res2.blocks.filter(b => b.type === 'rest');
    
    assert(focusBlocks.length >= 3, 'Should create at least 3 focus blocks for 3 hours');
    assert(restBlocks.length >= 2, 'Should create rest buffers between focus blocks');
    
    const totalDuration = res2.blocks.reduce((acc, b) => acc + b.durationMinutes, 0);
    assert.strictEqual(totalDuration, 180, 'Total block duration (focus + rest) should fill 180 mins');

    printCard("2. Multi-Hour Duration Chunking", [
      `Input: "${prompt2}"`,
      `✓ Start Time: 5:00 PM (540 mins from 8 AM)`,
      `✓ Focus Blocks: ${focusBlocks.length} | Rest Blocks: ${restBlocks.length}`,
      `✓ Total Allocated Time: ${totalDuration}m (Full 3 hours)`,
      `✓ PASS`
    ]);
    passed++;
  } catch (err) {
    console.error(`❌ TEST 2 FAILED: ${err.message}\n`);
    failed++;
  }

  // 3. Time Range Extraction
  try {
    const prompt3 = "Write chem record from 5:30 to 8:00 pm";
    const res3 = await processScheduleWithAgents(prompt3);

    assert.strictEqual(res3.ui_state, 'schedule', 'UI state should be schedule');
    assert.strictEqual(res3.requested_start_minutes, 570, 'Start time should be 5:30 PM (570 mins from 8 AM)');
    assert.strictEqual(res3.approved_raw_tasks[0].duration_minutes, 150, 'Duration should be 150 mins (2.5 hours)');

    const title = res3.approved_raw_tasks[0].title;
    assert.strictEqual(title, 'Write Chem Record', 'Title should be clean');

    printCard("3. Time Range Extraction", [
      `Input: "${prompt3}"`,
      `✓ Start Time: 5:30 PM | Duration: 150 mins`,
      `✓ Task Title: "${title}"`,
      `✓ PASS`
    ]);
    passed++;
  } catch (err) {
    console.error(`❌ TEST 3 FAILED: ${err.message}\n`);
    failed++;
  }

  // 4. Rescue Day Logic
  try {
    const mockBlocks = [
      { id: 'b1', title: 'Study Organic Chemistry', duration: 45, startMinutes: 60, startTime: '9:00 AM' },
      { id: 'b2', title: 'Rest & Refresh', duration: 15, startMinutes: 105, startTime: '9:45 AM' },
      { id: 'b3', title: 'Write Report', duration: 45, startMinutes: 120, startTime: '10:00 AM' },
    ];
    const completedBlockIds = new Set(['b1']); // b1 completed, b2 and b3 overdue
    const nowMinutes = 300; // Currently 1:00 PM (300 mins from 8 AM)

    const rescuedBlocks = rescueDaySchedule(mockBlocks, completedBlockIds, nowMinutes);

    const b1 = rescuedBlocks.find(b => b.id === 'b1');
    const b2 = rescuedBlocks.find(b => b.id === 'b2');
    const b3 = rescuedBlocks.find(b => b.id === 'b3');

    assert.strictEqual(b1.startMinutes, 60, 'Completed block should remain untouched at 9:00 AM');
    assert.strictEqual(b2.startMinutes, 300, 'First overdue incomplete block should shift to start NOW (1:00 PM)');
    assert.strictEqual(b3.startMinutes, 315, 'Subsequent overdue block should stack immediately after (1:15 PM)');

    printCard("4. Zero-Guilt Rescue Day Logic", [
      `Completed Blocks: 1 | Rescheduled Overdue: 2`,
      `✓ Completed Task Untouched: ${b1.title} at ${b1.startTime}`,
      `✓ Rescheduled Block 1: ${b2.title} -> ${b2.startTime} (${b2.startMinutes}m)`,
      `✓ Rescheduled Block 2: ${b3.title} -> ${b3.startTime} (${b3.startMinutes}m)`,
      `✓ PASS`
    ]);
    passed++;
  } catch (err) {
    console.error(`❌ TEST 4 FAILED: ${err.message}\n`);
    failed++;
  }

  console.log("=================================================");
  console.log(` MASTER TEST SUITE COMPLETE: ${passed} PASSED, ${failed} FAILED`);
  console.log("=================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runMasterTestSuite();

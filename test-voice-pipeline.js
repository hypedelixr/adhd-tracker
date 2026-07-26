import { processScheduleWithAgents } from './aiService.js';
import assert from 'assert';

async function runTests() {
  console.log("=================================================");
  console.log("Starting Automated Voice Pipeline Test Suite");
  console.log("=================================================\n");

  let passed = 0;
  let failed = 0;

  // Test Case 1: Conversational start time + filler words
  try {
    const prompt1 = "hey can you schedule like 2 hours of maths study starting at 6pm";
    console.log(`[TEST 1] Input: "${prompt1}"`);
    const res1 = await processScheduleWithAgents(prompt1);

    console.log(`- UI State: ${res1.ui_state}`);
    console.log(`- Requested Start Minutes: ${res1.requested_start_minutes} (600 mins = 6:00 PM)`);
    console.log(`- Approved Tasks:`, res1.approved_raw_tasks);
    console.log(`- Generated Blocks Count: ${res1.blocks.length}`);

    assert.strictEqual(res1.ui_state, 'schedule', 'UI state should be schedule');
    assert.strictEqual(res1.requested_start_minutes, 600, 'Start time should be 6:00 PM (600 mins from 8 AM)');
    
    // Assert approved task duration is 120 minutes
    assert.strictEqual(res1.approved_raw_tasks[0].duration_minutes, 120, 'Maths study task duration should equal 120 mins');

    // Total duration of all blocks generated for Maths Study (focus + rest) should equal 120 mins
    const mathsBlocks = res1.blocks.filter(b => b.title.includes('Maths Study') || b.title.includes('Rest & Refresh'));
    const totalMathsDuration = mathsBlocks.reduce((acc, b) => acc + b.durationMinutes, 0);
    assert.strictEqual(totalMathsDuration, 120, 'Total block duration (focus + rest) should fill full 120 mins');

    // Assert title doesn't contain filler words like 'hey', 'can you', 'like', 'starting at'
    const rawTaskTitle = res1.approved_raw_tasks[0].title;
    assert.strictEqual(rawTaskTitle, 'Maths Study', 'Task title should be stripped of filler words');

    console.log("✅ TEST 1 PASSED\n");
    passed++;
  } catch (err) {
    console.error("❌ TEST 1 FAILED:", err.message, "\n");
    failed++;
  }

  // Test Case 2: Indirect duration request (Time range)
  try {
    const prompt2 = "i need to write chemistry record from 5:30 to 8:00 pm";
    console.log(`[TEST 2] Input: "${prompt2}"`);
    const res2 = await processScheduleWithAgents(prompt2);

    console.log(`- UI State: ${res2.ui_state}`);
    console.log(`- Requested Start Minutes: ${res2.requested_start_minutes} (570 mins = 5:30 PM)`);
    console.log(`- Approved Tasks:`, res2.approved_raw_tasks);
    console.log(`- Generated Blocks Count: ${res2.blocks.length}`);

    assert.strictEqual(res2.ui_state, 'schedule', 'UI state should be schedule');
    assert.strictEqual(res2.requested_start_minutes, 570, 'Start time should be 5:30 PM (570 mins from 8 AM)');

    // Total duration range from 5:30 to 8:00 PM is 150 mins
    const chemistryBlocks = res2.blocks.filter(b => b.title.includes('Chemistry Record') || b.title.includes('Rest & Refresh'));
    assert(chemistryBlocks.length > 0, 'Should contain Chemistry Record blocks');
    
    const taskTitle = res2.approved_raw_tasks[0].title;
    assert(!/from|5:30|8:00|i need to/i.test(taskTitle), 'Task title should be stripped of time phrases and fillers');
    assert.strictEqual(taskTitle, 'Write Chemistry Record', 'Task title should be clean');

    console.log("✅ TEST 2 PASSED\n");
    passed++;
  } catch (err) {
    console.error("❌ TEST 2 FAILED:", err.message, "\n");
    failed++;
  }

  // Test Case 3: Simple tasks without explicit time
  try {
    const prompt3 = "buy laundry detergent and email professor";
    console.log(`[TEST 3] Input: "${prompt3}"`);
    const res3 = await processScheduleWithAgents(prompt3);

    console.log(`- UI State: ${res3.ui_state}`);
    console.log(`- Approved Tasks:`, res3.approved_raw_tasks);
    console.log(`- Generated Blocks Count: ${res3.blocks.length}`);

    assert.strictEqual(res3.ui_state, 'schedule', 'UI state should be schedule');
    assert.strictEqual(res3.approved_raw_tasks.length, 2, 'Should approve 2 tasks');
    assert(res3.blocks.length >= 2, 'Should generate blocks for both tasks');

    const titles = res3.approved_raw_tasks.map(t => t.title);
    assert(titles.some(t => t.includes('Laundry') || t.includes('Clean')), 'Should include laundry task');
    assert(titles.some(t => t.includes('Email') || t.includes('Professor')), 'Should include email task');

    console.log("✅ TEST 3 PASSED\n");
    passed++;
  } catch (err) {
    console.error("❌ TEST 3 FAILED:", err.message, "\n");
    failed++;
  }

  console.log("=================================================");
  console.log(`Test Suite Complete: ${passed} Passed, ${failed} Failed`);
  console.log("=================================================");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();

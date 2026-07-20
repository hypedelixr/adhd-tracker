import { createClient } from '@supabase/supabase-js';

// Initialize Supabase client using Vite env variables
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

// LocalStorage helpers for offline/no-config fallback
const getLocalBlocks = () => {
  try {
    return JSON.parse(localStorage.getItem('adhd_time_blocks') || '[]');
  } catch (e) {
    return [];
  }
};

const saveLocalBlocks = (blocks) => {
  localStorage.setItem('adhd_time_blocks', JSON.stringify(blocks));
};

/**
 * Bulk inserts the JSON array from the AI engine into the database.
 * Falls back to LocalStorage if Supabase credentials are not configured.
 */
export async function saveSchedule(userId, blocksArray, date = new Date().toISOString().split('T')[0]) {
  if (!supabase) {
    console.warn("Supabase credentials not configured. Saving schedule locally to LocalStorage.");
    const newBlocks = blocksArray.map((block, index) => ({
      id: block.id || `block-${Date.now()}-${index}`,
      user_id: userId,
      title: block.title,
      duration_minutes: block.durationMinutes || block.duration_minutes || block.duration || 30,
      block_type: (block.type || block.block_type || 'focus').toLowerCase(),
      order_index: index,
      scheduled_date: date,
      created_at: new Date().toISOString()
    }));
    
    const existing = getLocalBlocks();
    // Filter out previous blocks for this user and date to overwrite
    const filtered = existing.filter(b => !(b.user_id === userId && b.scheduled_date === date));
    const updated = [...filtered, ...newBlocks];
    saveLocalBlocks(updated);
    return newBlocks;
  }

  const timeBlocks = blocksArray.map((block, index) => ({
    user_id: userId,
    title: block.title,
    duration_minutes: block.durationMinutes || block.duration_minutes || block.duration || 30,
    block_type: (block.type || block.block_type || 'focus').toLowerCase(),
    order_index: index,
    scheduled_date: date
  }));

  const { data, error } = await supabase
    .from('time_blocks')
    .insert(timeBlocks)
    .select();

  if (error) throw error;
  return data;
}

/**
 * Fetches blocks for a specific user and date.
 * Falls back to LocalStorage if Supabase credentials are not configured.
 */
export async function getSchedule(userId, date) {
  if (!supabase) {
    console.warn("Supabase credentials not configured. Fetching schedule from LocalStorage.");
    const existing = getLocalBlocks();
    return existing
      .filter(b => b.user_id === userId && b.scheduled_date === date)
      .sort((a, b) => a.order_index - b.order_index);
  }

  const { data, error } = await supabase
    .from('time_blocks')
    .select('*')
    .eq('user_id', userId)
    .eq('scheduled_date', date)
    .order('order_index', { ascending: true });

  if (error) throw error;
  return data;
}

/**
 * Deletes a block by ID.
 * Falls back to LocalStorage if Supabase credentials are not configured.
 */
export async function deleteBlock(blockId) {
  if (!supabase) {
    console.warn("Supabase credentials not configured. Deleting block from LocalStorage.");
    const existing = getLocalBlocks();
    const updated = existing.filter(b => b.id !== blockId);
    saveLocalBlocks(updated);
    return true;
  }

  const { error } = await supabase
    .from('time_blocks')
    .delete()
    .eq('id', blockId);

  if (error) throw error;
  return true;
}

/**
 * Persists the full pipeline output.
 * timeline_blocks → saveSchedule (Supabase / localStorage).
 * triage state + overflow → localStorage under 'adhd_pipeline_state'.
 */
export async function savePipelineResult(userId, pipelineOutput, date) {
  const dateStr = date || new Date().toISOString().split('T')[0];

  const statePayload = {
    ui_state: pipelineOutput.ui_state,
    triage_action: pipelineOutput.triage_action || null,
    overflow_dump_drawer: pipelineOutput.overflow_dump_drawer || [],
    saved_at: new Date().toISOString(),
  };
  try {
    localStorage.setItem('adhd_pipeline_state', JSON.stringify(statePayload));
  } catch (_) { /* node/SSR guard */ }

  if (pipelineOutput.ui_state === 'triage' || !pipelineOutput.timeline_blocks?.length) {
    return { state: statePayload, blocks: [] };
  }

  const blocksForDb = pipelineOutput.timeline_blocks.map((b, i) => ({
    title: b.title,
    duration_minutes: b.duration_minutes,
    block_type: b.block_type,
    type: b.block_type,
    order_index: i,
  }));

  const saved = await saveSchedule(userId, blocksForDb, dateStr);
  return { state: statePayload, blocks: saved };
}

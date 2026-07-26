import React, { useState, useEffect } from 'react';
import { getSchedule, saveSchedule, deleteBlock as dbDeleteBlock } from './db.js';
import { processScheduleWithAgents } from './aiService.js';
import { audioEngine } from './audioEngine.js';

const MOCK_USER_ID = '11111111-1111-1111-1111-111111111111';

export default function AdhdPlanner() {
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [isZenMode, setIsZenMode] = useState(false);
  const [uiState, setUiState] = useState('schedule');
  const [triageAction, setTriageAction] = useState(null);
  const [mindDump, setMindDump] = useState('');
  const [expandedBlockIds, setExpandedBlockIds] = useState(new Set());
  
  // Audio Player State
  const [activeAudioTrack, setActiveAudioTrack] = useState('silence');
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [volume, setVolume] = useState(0.5);

  // Overflow Dump Drawer State
  const [overflowTasks, setOverflowTasks] = useState([]);
  const [isOverflowOpen, setIsOverflowOpen] = useState(true);

  // New states for features
  const [completedBlockIds, setCompletedBlockIds] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('adhd_completed_blocks') || '[]'));
    } catch {
      return new Set();
    }
  });
  const [isWinsShelfOpen, setIsWinsShelfOpen] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = React.useRef(null);
  const voiceTimeoutRef = React.useRef(null);
  const transcriptRef = React.useRef('');
  const handleAddBlockRef = React.useRef(null);

  const [mindDumpsList, setMindDumpsList] = useState([
    { id: 1, text: 'Email professor about extension' },
    { id: 2, text: 'Buy laundry detergent' },
  ]);

  const colorPalettes = [
    {
      light: 'bg-blue-50/90 text-blue-900 border-blue-200/60 hover:bg-blue-100/80',
      dark: 'dark:bg-blue-950/40 dark:text-blue-200 dark:border-blue-900/40 dark:hover:bg-blue-950/60',
      zen: 'bg-[var(--color-zen-blue)] text-blue-950 dark:bg-black dark:text-zinc-100 border-blue-200/40 dark:border-zinc-800',
    },
    {
      light: 'bg-emerald-50/90 text-emerald-900 border-emerald-200/60 hover:bg-emerald-100/80',
      dark: 'dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-900/40 dark:hover:bg-emerald-950/60',
      zen: 'bg-[var(--color-zen-emerald)] text-emerald-950 dark:bg-black dark:text-zinc-100 border-emerald-200/40 dark:border-zinc-800',
    },
    {
      light: 'bg-purple-50/90 text-purple-900 border-purple-200/60 hover:bg-purple-100/80',
      dark: 'dark:bg-purple-950/40 dark:text-purple-200 dark:border-purple-900/40 dark:hover:bg-purple-950/60',
      zen: 'bg-[var(--color-zen-purple)] text-purple-950 dark:bg-black dark:text-zinc-100 border-purple-200/40 dark:border-zinc-800',
    },
    {
      light: 'bg-amber-50/90 text-amber-900 border-amber-200/60 hover:bg-amber-100/80',
      dark: 'dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-900/40 dark:hover:bg-amber-950/60',
      zen: 'bg-[var(--color-zen-amber)] text-amber-950 dark:bg-black dark:text-zinc-100 border-amber-200/40 dark:border-zinc-800',
    },
    {
      light: 'bg-rose-50/90 text-rose-900 border-rose-200/60 hover:bg-rose-100/80',
      dark: 'dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-900/40 dark:hover:bg-rose-950/60',
      zen: 'bg-[var(--color-zen-rose)] text-rose-950 dark:bg-black dark:text-zinc-100 border-rose-200/40 dark:border-zinc-800',
    },
  ];

  const [blocks, setBlocks] = useState([]);

  // Real local time minutes from 8:00 AM (starts with local time if in 8 AM - 8 PM window, otherwise defaults to 150)
  const [currentMinutesFromStart, setCurrentMinutesFromStart] = useState(() => {
    const now = new Date();
    const currentTotal = now.getHours() * 60 + now.getMinutes();
    const startTotal = 8 * 60;
    const diff = currentTotal - startTotal;
    if (diff >= 0 && diff <= 720) {
      return diff;
    }
    return 150; // Default to 10:30 AM if outside timeline
  });

  useEffect(() => {
    audioEngine.setOnTrackChange((track, playing) => {
      setActiveAudioTrack(track);
      setIsAudioPlaying(playing);
    });
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      const currentTotal = now.getHours() * 60 + now.getMinutes();
      const startTotal = 8 * 60;
      const diff = currentTotal - startTotal;
      if (diff >= 0 && diff <= 720) {
        setCurrentMinutesFromStart(diff);
      }
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  const scale = 2;

  const hours = Array.from({ length: 13 }, (_, i) => {
    const hour = 8 + i;
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour > 12 ? hour - 12 : hour;
    return `${displayHour} ${ampm}`;
  });

  const minutesToTimeString = (mins) => {
    const totalMins = 8 * 60 + mins;
    const hours24 = Math.floor(totalMins / 60) % 24;
    const minutes = totalMins % 60;
    const ampm = hours24 >= 12 ? 'PM' : 'AM';
    const displayHour = hours24 % 12 === 0 ? 12 : hours24 % 12;
    const displayMinutes = minutes.toString().padStart(2, '0');
    return `${displayHour}:${displayMinutes} ${ampm}`;
  };

  // Load schedule on mount
  useEffect(() => {
    localStorage.setItem('adhd_completed_blocks', JSON.stringify([...completedBlockIds]));
  }, [completedBlockIds]);

  // Keep ref up to date for setTimeout in voice input
  useEffect(() => {
    handleAddBlockRef.current = handleAddBlock;
  });

  // Voice recognition setup
  useEffect(() => {
    if (typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)) {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = false;
      recognitionRef.current.interimResults = true;

      recognitionRef.current.onresult = (event) => {
        const current = Array.from(event.results)
          .map(result => result[0].transcript)
          .join('');
        
        transcriptRef.current = current;
        setMindDump(current);

        if (voiceTimeoutRef.current) clearTimeout(voiceTimeoutRef.current);
        voiceTimeoutRef.current = setTimeout(() => {
          recognitionRef.current?.stop();
        }, 2000); // Wait 2s of silence to stop and trigger onend
      };

      recognitionRef.current.onerror = (e) => {
        console.error("Speech error", e.error);
        setIsListening(false);
      };

      recognitionRef.current.onend = () => {
        setIsListening(false);
        const finalInput = transcriptRef.current.trim();
        if (finalInput) {
          if (handleAddBlockRef.current) handleAddBlockRef.current(null, finalInput);
        }
        transcriptRef.current = '';
      };
    }
  }, []);

  const toggleVoiceInput = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      if (voiceTimeoutRef.current) clearTimeout(voiceTimeoutRef.current);
    } else {
      if (voiceTimeoutRef.current) clearTimeout(voiceTimeoutRef.current);
      setMindDump('');
      transcriptRef.current = '';
      try {
        recognitionRef.current?.start();
        setIsListening(true);
      } catch (e) {
        console.warn("Could not start speech recognition", e);
      }
    }
  };

  useEffect(() => {
    async function loadData() {
      try {
        const todayStr = new Date().toISOString().split('T')[0];
        
        // Restore active triage state and overflow drawer from today in localStorage
        try {
          const savedStateStr = localStorage.getItem('adhd_pipeline_state');
          if (savedStateStr) {
            const savedState = JSON.parse(savedStateStr);
            if (savedState.saved_at && savedState.saved_at.split('T')[0] === todayStr) {
              if (savedState.ui_state === 'triage') {
                setUiState('triage');
                setTriageAction(savedState.triage_action);
              }
              if (savedState.overflow_dump_drawer && Array.isArray(savedState.overflow_dump_drawer)) {
                setOverflowTasks(savedState.overflow_dump_drawer);
              }
            }
          }
        } catch (stateErr) {
          console.error("Failed to parse state from localStorage:", stateErr);
        }

        const dbBlocks = await getSchedule(MOCK_USER_ID, todayStr);
        if (dbBlocks && dbBlocks.length > 0) {
          let currentStart = 60; // default start at 9:00 AM
          const loadedBlocks = dbBlocks.map((dbb, idx) => {
            const startMins = currentStart;
            currentStart += dbb.duration_minutes;
            let type = 'Focus';
            if (dbb.block_type === 'rest') type = 'Break';
            else if (dbb.block_type === 'buffer') type = 'Buffer';

            let colorClass = colorPalettes[idx % colorPalettes.length];
            if (dbb.block_type === 'buffer') {
              colorClass = {
                light: 'bg-slate-50/40 text-slate-500 border-slate-200/60 border-dashed hover:bg-slate-100/50',
                dark: 'dark:bg-zinc-950/20 dark:text-zinc-400 dark:border-zinc-800/40 dark:border-dashed dark:hover:bg-zinc-950/40',
                zen: 'bg-[var(--color-zen-gray)] text-zinc-700 dark:bg-[var(--color-zen-dark-gray)] dark:text-zinc-300 border-zinc-200/40 border-dashed'
              };
            } else if (dbb.block_type === 'rest') {
              colorClass = colorPalettes[1];
            }

            return {
              id: dbb.id,
              title: dbb.title,
              duration: dbb.duration_minutes,
              type: type,
              startTime: minutesToTimeString(startMins),
              startMinutes: startMins,
              description: type === 'Break' ? 'Stretch, hydrate, breathe.' : type === 'Buffer' ? 'Transition cushion.' : 'Scheduled task block.',
              initiation_step: dbb.initiation_step || null,
              ambient_metadata: typeof dbb.ambient_metadata === 'string' ? JSON.parse(dbb.ambient_metadata) : dbb.ambient_metadata || null,
              colorClass: colorClass
            };
          });
          setBlocks(loadedBlocks);
        } else {
          // Default initial blocks
          const initialBlocks = [
            {
              id: `block-${Date.now()}-1`,
              title: 'Study Organic Chemistry',
              duration: 45,
              type: 'Focus',
              startTime: '9:00 AM',
              startMinutes: 60,
              description: 'Deep focus study block with brown noise.',
              initiation_step: '⚡ Open textbook to page 12',
              ambient_metadata: { recommended_audio: 'brown_noise' },
              colorClass: colorPalettes[0],
            },
            {
              id: `block-${Date.now()}-2`,
              title: 'Rest & Refresh',
              duration: 15,
              type: 'Break',
              startTime: '9:45 AM',
              startMinutes: 105,
              description: 'Stretch, hydrate, breathe.',
              ambient_metadata: { recommended_audio: 'nature_ambient' },
              colorClass: colorPalettes[1],
            },
          ];
          setBlocks(initialBlocks);
        }
      } catch (err) {
        console.error("Failed to load schedule from database:", err);
      }
    }
    loadData();
  }, []);

  const handleAddBlock = async (e, forceText) => {
    if (e) e.preventDefault();
    const taskInput = (forceText || mindDump).trim();
    if (!taskInput) return;

    try {
      const aiResult = await processScheduleWithAgents(taskInput);
      
      // Save state payload to localStorage
      try {
        const statePayload = {
          ui_state: aiResult.ui_state,
          triage_action: aiResult.triage_action || null,
          overflow_dump_drawer: aiResult.overflow_dump_drawer || [],
          saved_at: new Date().toISOString(),
        };
        localStorage.setItem('adhd_pipeline_state', JSON.stringify(statePayload));
      } catch (e) {
        console.error("Failed to store pipeline state:", e);
      }

      if (aiResult.overflow_dump_drawer) {
        setOverflowTasks(aiResult.overflow_dump_drawer);
      }

      if (aiResult.ui_state === 'triage') {
        setUiState('triage');
        setTriageAction(aiResult.triage_action);
        setMindDump('');
        return;
      }

      setUiState('schedule');

      // Check if user requested a specific start time (e.g. from 6pm onwards)
      let nextStartMinutes;
      if (typeof aiResult.requested_start_minutes === 'number' && !isNaN(aiResult.requested_start_minutes)) {
        nextStartMinutes = aiResult.requested_start_minutes;
      } else {
        const now = new Date();
        const currentTotal = now.getHours() * 60 + now.getMinutes();
        const startTotal = 8 * 60; // 8:00 AM baseline
        nextStartMinutes = currentTotal - startTotal;
        if (nextStartMinutes < 0 || nextStartMinutes > 720) {
          nextStartMinutes = 60; // Default to 9:00 AM if outside timeline
        }
      }

      const newBlocks = [];
      
      if (aiResult.blocks && aiResult.blocks.length > 0) {
        aiResult.blocks.forEach((block) => {
          const startMins = nextStartMinutes < 720 ? nextStartMinutes : 60;
          
          let colorClass = colorPalettes[0];
          if (block.colorCategory === 'pastel-blue') colorClass = colorPalettes[0];
          else if (block.colorCategory === 'pastel-green') colorClass = colorPalettes[1];
          else if (block.colorCategory === 'pastel-purple') colorClass = colorPalettes[2];
          else if (block.colorCategory === 'neutral-gray') {
            colorClass = {
              light: 'bg-slate-100/90 text-slate-600 border-slate-300/80 border-dashed hover:bg-slate-200/70',
              dark: 'dark:bg-zinc-900/60 dark:text-zinc-300 dark:border-zinc-700/60 dark:border-dashed dark:hover:bg-zinc-800/60',
              zen: 'bg-[var(--color-zen-gray)] text-zinc-700 dark:bg-[var(--color-zen-dark-gray)] dark:text-zinc-300 border-zinc-200/40 border-dashed'
            };
          }

          const taskBlock = {
            id: block.id,
            title: block.title,
            duration: block.durationMinutes,
            type: block.type === 'focus' ? 'Focus' : block.type === 'rest' ? 'Break' : 'Buffer',
            startTime: minutesToTimeString(startMins),
            startMinutes: startMins,
            description: block.type === 'rest' ? 'Stretch, hydrate, breathe.' : block.type === 'buffer' ? 'Transition cushion.' : 'Scheduled task block.',
            initiation_step: block.initiation_step,
            ambient_metadata: block.ambient_metadata,
            colorClass: colorClass,
          };
          newBlocks.push(taskBlock);
          
          nextStartMinutes = startMins + block.durationMinutes;
        });
      }

      setBlocks(newBlocks);
      setMindDump('');

      const todayStr = new Date().toISOString().split('T')[0];
      const blocksToSave = newBlocks.map(b => ({
        id: b.id,
        title: b.title,
        durationMinutes: b.duration,
        type: b.type === 'Focus' ? 'focus' : b.type === 'Break' ? 'rest' : 'buffer',
        initiation_step: b.initiation_step,
        ambient_metadata: b.ambient_metadata
      }));
      await saveSchedule(MOCK_USER_ID, blocksToSave, todayStr);
    } catch (err) {
      console.error("Failed to generate schedule from AI:", err);
    }
  };

  const deleteBlock = async (id) => {
    const updatedBlocks = blocks.filter((block) => block.id !== id);
    setBlocks(updatedBlocks);

    try {
      await dbDeleteBlock(id);
      const todayStr = new Date().toISOString().split('T')[0];
      const blocksToSave = updatedBlocks.map(b => ({
        id: b.id,
        title: b.title,
        durationMinutes: b.duration,
        type: b.type === 'Break' ? 'rest' : 'focus'
      }));
      await saveSchedule(MOCK_USER_ID, blocksToSave, todayStr);
    } catch (err) {
      console.error("Failed to delete block from database:", err);
    }
  };

  const addOverflowToSchedule = (taskTitle) => {
    setMindDump(taskTitle);
    setOverflowTasks(prev => prev.filter(t => t.title !== taskTitle));
  };

  const toggleCompleted = (e, blockId) => {
    e.stopPropagation();
    setCompletedBlockIds(prev => {
      const next = new Set(prev);
      if (next.has(blockId)) next.delete(blockId);
      else next.add(blockId);
      return next;
    });
  };

  const handleRescueDay = async () => {
    // 1. Find all incomplete blocks that are in the past (overdue)
    const incompleteBlocks = blocks.filter(b => !completedBlockIds.has(b.id));
    const completedBlocks = blocks.filter(b => completedBlockIds.has(b.id));

    if (incompleteBlocks.length === 0) return;

    // Start rescheduling from NOW
    let nextStartMins = currentMinutesFromStart;
    
    // Sort incomplete blocks by their original order (startMinutes)
    incompleteBlocks.sort((a, b) => a.startMinutes - b.startMinutes);

    const rescheduledIncomplete = incompleteBlocks.map(b => {
      const updated = {
        ...b,
        startMinutes: nextStartMins,
        startTime: minutesToTimeString(nextStartMins)
      };
      nextStartMins += b.duration;
      return updated;
    });

    const newBlocks = [...completedBlocks, ...rescheduledIncomplete];
    // Re-sort by startMinutes for rendering consistency
    newBlocks.sort((a, b) => a.startMinutes - b.startMinutes);
    
    setBlocks(newBlocks);

    // Persist shifted schedule
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const blocksToSave = newBlocks.map(b => ({
        id: b.id,
        title: b.title,
        durationMinutes: b.duration,
        type: b.type === 'Focus' ? 'focus' : b.type === 'Break' ? 'rest' : 'buffer',
        initiation_step: b.initiation_step,
        ambient_metadata: b.ambient_metadata
      }));
      await saveSchedule(MOCK_USER_ID, blocksToSave, todayStr);
    } catch (err) {
      console.error("Failed to save rescued schedule:", err);
    }
  };

  const activeBlock = blocks.find(
    (b) => currentMinutesFromStart >= b.startMinutes && currentMinutesFromStart < b.startMinutes + b.duration
  ) || blocks.find((b) => b.startMinutes > currentMinutesFromStart) || blocks[0];

  const toggleExpand = (block, e) => {
    e.stopPropagation();
    const newSet = new Set(expandedBlockIds);
    if (newSet.has(block.id)) newSet.delete(block.id);
    else newSet.add(block.id);
    setExpandedBlockIds(newSet);

    // Dopamine Audio Trigger: auto-play recommended track on block click
    const recommendedAudio = block.ambient_metadata?.recommended_audio || (block.type === 'Focus' ? 'brown_noise' : 'nature_ambient');
    if (recommendedAudio && recommendedAudio !== 'silence') {
      audioEngine.playTrack(recommendedAudio);
    }
  };

  const handleAudioTrackSelect = (trackName) => {
    if (trackName === 'silence' || trackName === activeAudioTrack && isAudioPlaying) {
      audioEngine.stop();
    } else {
      audioEngine.playTrack(trackName);
    }
  };

  const handleVolumeChange = (e) => {
    const newVol = parseFloat(e.target.value);
    setVolume(newVol);
    audioEngine.setVolume(newVol);
  };

  return (
    <div className={isDarkMode ? 'dark' : ''}>
      <div className="h-screen w-screen overflow-hidden bg-slate-50 dark:bg-zinc-950 text-slate-800 dark:text-zinc-200 transition-colors duration-300 font-sans antialiased flex flex-col items-center">
        
        {uiState === 'triage' ? (
          <div className="h-screen w-screen overflow-hidden bg-zinc-950 text-zinc-100 flex flex-col items-center justify-between p-8 md:p-12 transition-all duration-500 relative select-none">
            {/* Calming abstract gradient background */}
            <div className="absolute top-[-20%] left-[-20%] w-[60%] h-[60%] rounded-full bg-purple-900/10 blur-[120px] pointer-events-none" />
            <div className="absolute bottom-[-20%] right-[-20%] w-[60%] h-[60%] rounded-full bg-indigo-900/10 blur-[120px] pointer-events-none" />
            
            {/* Top header block */}
            <div className="w-full max-w-xl flex justify-between items-center z-10">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" />
                <span className="text-xs uppercase tracking-widest font-bold text-zinc-400">Overwhelm Triage Intercept</span>
              </div>
              {triageAction?.grounding_type && (
                <span className="text-[10px] uppercase tracking-widest font-semibold px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400">
                  {triageAction.grounding_type} grounding
                </span>
              )}
            </div>

            {/* Main content: Breathing guide and Action */}
            <div className="flex-1 flex flex-col items-center justify-center text-center max-w-2xl mx-auto my-8 z-10">
              {/* Breathing circle indicator */}
              <div className="relative mb-16 flex items-center justify-center">
                <div className="w-36 h-36 rounded-full bg-purple-500/20 border border-purple-500/40 animate-breathe flex items-center justify-center shadow-2xl" />
                <div className="absolute text-[12px] uppercase tracking-widest text-purple-200 font-bold font-mono opacity-90">
                  Breathe
                </div>
              </div>

              <span className="text-xs font-semibold uppercase tracking-widest text-rose-400 mb-4 block">
                Focus on this single grounding action:
              </span>
              <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight text-white leading-tight max-w-xl">
                {triageAction?.title || "Drink one cold glass of water"}
              </h1>
              <p className="text-sm text-zinc-400 max-w-md mt-6 leading-relaxed">
                Your brain is experiencing high cognitive friction. We have put your schedule on pause to protect your nervous system. Take a moment to ground yourself.
              </p>
            </div>

            {/* Footer action button */}
            <div className="w-full max-w-xl flex flex-col items-center gap-4 z-10">
              <button 
                onClick={() => {
                  setUiState('schedule');
                  try {
                    const savedStateStr = localStorage.getItem('adhd_pipeline_state');
                    if (savedStateStr) {
                      const savedState = JSON.parse(savedStateStr);
                      savedState.ui_state = 'schedule';
                      savedState.triage_action = null;
                      localStorage.setItem('adhd_pipeline_state', JSON.stringify(savedState));
                    }
                  } catch (e) {
                    console.error(e);
                  }
                }}
                className="px-8 py-3.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 hover:text-white rounded-xl border border-zinc-800 hover:border-zinc-700 transition-all text-xs font-bold uppercase tracking-widest cursor-pointer shadow-lg hover:shadow-purple-500/10 active:scale-[0.98]"
              >
                I feel calmer · Return to Planner
              </button>
            </div>
          </div>
        ) : isZenMode ? (
          <div className={`h-screen w-screen overflow-hidden flex flex-col justify-between p-8 transition-all duration-500 ${
            activeBlock 
              ? activeBlock.colorClass.zen
              : 'bg-slate-50 text-slate-800 dark:bg-black dark:text-zinc-100'
          }`}>
            <header className="flex justify-between items-center w-full max-w-4xl mx-auto">
              <span className="text-xs uppercase tracking-widest font-bold opacity-60">Zen Mode Active</span>
              <button
                onClick={() => setIsZenMode(false)}
                className="px-4 py-2 rounded-xl bg-white/20 hover:bg-white/30 dark:bg-black/20 dark:hover:bg-black/30 backdrop-blur-md transition-all text-xs font-semibold uppercase tracking-wider cursor-pointer border border-white/10"
              >
                Exit Zen
              </button>
            </header>

            <div className="flex-1 flex flex-col items-center justify-center text-center max-w-2xl mx-auto my-12">
              {activeBlock ? (
                <>
                  <div className="relative mb-8 select-none flex items-center justify-center">
                    {/* Ring Background */}
                    <svg className="absolute w-[280px] h-[280px] md:w-[320px] md:h-[320px] -rotate-90 opacity-10 text-current" viewBox="0 0 260 260">
                      <circle cx="130" cy="130" r="120" stroke="currentColor" strokeWidth="8" fill="none" />
                    </svg>
                    {/* Ring Progress */}
                    <svg className="absolute w-[280px] h-[280px] md:w-[320px] md:h-[320px] -rotate-90 text-current transition-all duration-1000 ease-linear" viewBox="0 0 260 260">
                      <circle cx="130" cy="130" r="120" stroke="currentColor" strokeWidth="8" fill="none"
                              strokeDasharray="753.98"
                              strokeDashoffset={753.98 - (Math.min(1, Math.max(0, (currentMinutesFromStart - activeBlock.startMinutes) / activeBlock.duration)) * 753.98)} 
                              strokeLinecap="round" />
                    </svg>
                    <div className="text-[60px] md:text-[80px] font-extrabold tracking-tighter leading-none font-mono opacity-80 z-10">
                      {minutesToTimeString(currentMinutesFromStart)}
                    </div>
                  </div>
                  <span className="text-xs font-semibold uppercase tracking-widest px-3 py-1.5 rounded-full bg-white/30 dark:bg-black/30 backdrop-blur-xs mb-6 relative z-10">
                    {activeBlock.type} Block ({activeBlock.duration} mins)
                  </span>
                  <h2 className="text-4xl md:text-5xl font-bold tracking-tight mb-4">{activeBlock.title}</h2>
                  {activeBlock.initiation_step && (
                    <p className="text-base md:text-lg opacity-90 leading-relaxed font-semibold max-w-lg mb-8 px-4 py-2 rounded-xl bg-white/20 dark:bg-black/20 backdrop-blur-xs">
                      {activeBlock.initiation_step}
                    </p>
                  )}
                  <div className="w-64 h-1.5 bg-current opacity-20 rounded-full overflow-hidden">
                    <div className="h-full bg-current opacity-90 transition-all duration-1000" style={{ width: '40%' }}></div>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-[80px] font-extrabold opacity-10 mb-6 select-none font-mono">
                    {minutesToTimeString(currentMinutesFromStart)}
                  </div>
                  <h2 className="text-3xl font-bold tracking-tight mb-3">Clear Spatial Horizon</h2>
                  <p className="text-sm opacity-60 max-w-md">
                    No active blocks at the moment. Take a deep breath and rest, or schedule a task to begin.
                  </p>
                </>
              )}
            </div>

            <footer className="w-full max-w-4xl mx-auto text-center text-xs opacity-55">
              Distraction-free environment. Click Exit Zen to return to your grid.
            </footer>
          </div>
        ) : (
          <>
            {/* Header */}
            <header className="w-full max-w-4xl px-6 pt-6 pb-4 flex flex-col md:flex-row justify-between md:items-center border-b border-slate-200/80 dark:border-zinc-800/80 gap-4">
              <div>
                <div className="flex items-center gap-3">
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                    Cognitive Flow
                  </h1>
                  <button
                    onClick={handleRescueDay}
                    className="ml-2 px-3 py-1.5 text-[10px] font-bold rounded-full bg-indigo-100/80 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 hover:bg-indigo-200/80 dark:hover:bg-indigo-800/50 transition-all flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95"
                    title="Shifts overdue incomplete tasks to start from now"
                  >
                    <span>🚀 Rescue My Day</span>
                  </button>
                  {overflowTasks.length > 0 && (
                    <span className="px-2.5 py-1 text-[11px] font-bold rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40 flex items-center gap-1 animate-pulse">
                      <span>🧠 Overflow:</span>
                      <span>{overflowTasks.length} parked</span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                  Spatial schedule architect. 8-point cognitive budget cap enforced.
                </p>
              </div>

              {/* Dopamine Audio & Control Bar */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200/60 dark:border-zinc-800/60 text-xs">
                  {/* Equalizer / Audio state indicator */}
                  <button
                    onClick={() => audioEngine.togglePlayPause()}
                    className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300 transition-all cursor-pointer flex items-center gap-1.5"
                    title={isAudioPlaying ? "Pause Audio" : "Play Recommended Track"}
                  >
                    {isAudioPlaying ? (
                      <div className="flex items-end gap-0.5 h-4 w-4 shrink-0">
                        <span className="w-0.5 bg-indigo-500 dark:bg-indigo-400 animate-soundwave-1" />
                        <span className="w-0.5 bg-indigo-500 dark:bg-indigo-400 animate-soundwave-2" />
                        <span className="w-0.5 bg-indigo-500 dark:bg-indigo-400 animate-soundwave-3" />
                        <span className="w-0.5 bg-indigo-500 dark:bg-indigo-400 animate-soundwave-4" />
                      </div>
                    ) : (
                      <svg className="w-4 h-4 text-slate-500" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    )}
                  </button>

                  <select
                    value={activeAudioTrack}
                    onChange={(e) => handleAudioTrackSelect(e.target.value)}
                    className="bg-transparent border-none text-xs font-semibold text-slate-700 dark:text-zinc-300 focus:outline-hidden cursor-pointer"
                  >
                    <option value="silence" className="dark:bg-zinc-900">🔇 Audio: Off</option>
                    <option value="brown_noise" className="dark:bg-zinc-900">🎚️ Brown Noise (Deep Focus)</option>
                    <option value="upbeat_lofi" className="dark:bg-zinc-900">🎵 Upbeat Lofi (Flow)</option>
                    <option value="nature_ambient" className="dark:bg-zinc-900">🌲 Nature Ambient (Rest)</option>
                  </select>

                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={volume}
                    onChange={handleVolumeChange}
                    className="w-14 h-1 bg-slate-300 dark:bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    title="Volume"
                  />
                </div>

                <button
                  onClick={() => setIsZenMode(true)}
                  className="p-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 transition-all text-xs font-medium flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  aria-label="Enter Zen Mode"
                >
                  <svg className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                  <span>Zen</span>
                </button>

                <button
                  onClick={() => setIsDarkMode(!isDarkMode)}
                  className="p-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 transition-all text-xs font-medium flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  aria-label="Toggle theme"
                >
                  {isDarkMode ? (
                    <svg className="w-3.5 h-3.5 text-amber-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m2.828-9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                    </svg>
                  ) : (
                    <svg className="w-3.5 h-3.5 text-slate-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                    </svg>
                  )}
                </button>
              </div>
            </header>

            {/* Main Layout */}
            <main className="w-full max-w-4xl px-6 py-4 flex-1 flex flex-col md:flex-row gap-6 overflow-hidden min-h-0 pb-20">
              
              {/* Spatial Timeline Column */}
              <div className="flex-1 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800/80 p-5 shadow-xs flex flex-col min-h-0 overflow-hidden">
                <div className="flex justify-between items-center mb-4 shrink-0">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-50">
                    Today's Spatial Timeline (8 AM – 8 PM)
                  </h2>
                  <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-zinc-500">
                    <span className="inline-block w-2.5 h-2.5 rounded-full border border-dashed border-slate-400 dark:border-zinc-600"></span>
                    <span>2px = 1 min</span>
                  </div>
                </div>

                {/* Scrollable Container */}
                <div className="relative overflow-y-auto overflow-x-hidden flex-1 border border-slate-100 dark:border-zinc-800/80 rounded-xl bg-slate-50/50 dark:bg-zinc-950/30 pr-2 min-h-0">
                  <div className="relative flex w-full" style={{ height: `${12 * 120}px` }}>
                    
                    {/* Time Labels */}
                    <div className="w-20 select-none border-r border-slate-100 dark:border-zinc-900 pr-3 text-right flex flex-col justify-between py-0 z-10 bg-slate-50/90 dark:bg-zinc-950/40 backdrop-blur-xs">
                      {hours.map((time, idx) => (
                        <div
                          key={time}
                          className="text-[11px] font-medium text-slate-400 dark:text-zinc-500 font-mono flex items-center justify-end"
                          style={{
                            position: 'absolute',
                            top: `${idx * 120}px`,
                            right: '12px',
                            transform: 'translateY(-50%)',
                            height: '24px',
                          }}
                        >
                          {time}
                        </div>
                      ))}
                    </div>

                    {/* Timeline Grid & Blocks */}
                    <div className="flex-1 relative h-full">
                      {/* Grid Lines */}
                      {hours.map((_, idx) => (
                        <div
                          key={idx}
                          className="absolute left-0 right-0 border-t border-slate-100 dark:border-zinc-900"
                          style={{ top: `${idx * 120}px` }}
                        />
                      ))}

                      {/* Blocks */}
                      {blocks.map((block) => {
                        const top = block.startMinutes * scale;
                        const baseHeight = block.duration * scale;
                        const isExpanded = expandedBlockIds.has(block.id);
                        const isPassed = currentMinutesFromStart >= (block.startMinutes + block.duration);
                        const isCompleted = completedBlockIds.has(block.id);

                        const blockColorClass = isCompleted 
                          ? 'bg-emerald-50/40 text-emerald-600/70 border-emerald-200/40 dark:bg-emerald-950/20 dark:text-emerald-500/50 dark:border-emerald-900/30'
                          : isPassed
                            ? 'bg-slate-200/50 text-slate-400 border-slate-300/30 dark:bg-zinc-900/40 dark:text-zinc-600 dark:border-zinc-800/30'
                            : `${block.colorClass.light} ${block.colorClass.dark}`;

                        const recAudio = block.ambient_metadata?.recommended_audio;

                        return (
                          <div
                            key={block.id}
                            onClick={(e) => toggleExpand(block, e)}
                            className={`absolute left-3.5 w-[calc(100%-28px)] rounded-xl border px-3 py-1.5 flex flex-col justify-start transition-all duration-200 group cursor-pointer shadow-2xs ${blockColorClass}`}
                            style={{
                              top: `${top + 3}px`,
                              minHeight: `${Math.max(baseHeight - 6, 20)}px`,
                              height: isExpanded ? 'auto' : `${Math.max(baseHeight - 6, 20)}px`,
                              zIndex: isExpanded ? 30 : 10,
                              overflow: isExpanded ? 'visible' : 'hidden',
                            }}
                            title="Click to toggle details & play ambient audio"
                          >
                            {/* Delete Button */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteBlock(block.id);
                              }}
                              className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 transition-all p-0.5 rounded-md bg-white/50 dark:bg-zinc-950/50 z-40"
                              aria-label="Delete block"
                            >
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.3} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>

                            {/* Main Content Header */}
                            <div className="flex justify-between items-start pr-5">
                              <div className="flex items-start gap-2">
                                <button
                                  onClick={(e) => toggleCompleted(e, block.id)}
                                  className={`mt-0.5 shrink-0 w-4 h-4 rounded-full border flex items-center justify-center transition-all cursor-pointer shadow-xs ${
                                    isCompleted 
                                      ? 'bg-emerald-500 border-emerald-500 text-white' 
                                      : 'border-slate-300 dark:border-zinc-600 hover:border-emerald-400 dark:hover:border-emerald-500 bg-white/50 dark:bg-zinc-900/50'
                                  }`}
                                  title={isCompleted ? "Mark as uncompleted" : "Mark as completed"}
                                >
                                  {isCompleted && (
                                    <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                    </svg>
                                  )}
                                </button>
                                <span className={`font-semibold text-xs tracking-tight flex items-center gap-1 ${isCompleted ? 'line-through opacity-70' : ''}`}>
                                  {block.title}
                                  {recAudio && !isCompleted && (
                                    <span className="inline-flex items-center text-[10px] opacity-80" title={`Audio: ${recAudio}`}>
                                      {recAudio === 'brown_noise' ? '🎚️' : 
                                       recAudio === 'upbeat_lofi' ? '🎵' : 
                                       recAudio === 'nature_ambient' ? '🌲' : '🔇'}
                                    </span>
                                  )}
                                </span>
                              </div>
                              <span className="text-[10px] uppercase tracking-wider font-semibold opacity-75 shrink-0 ml-1.5">
                                {block.startTime} · {block.duration}m
                              </span>
                            </div>

                            {/* Micro-Action Initiation Step Pill */}
                            {block.initiation_step && (
                              <div className="mt-1 flex">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 border border-indigo-200/60 dark:border-indigo-800/40 shadow-2xs max-w-full">
                                  <span className="flex h-1 w-1 items-center justify-center rounded-full bg-indigo-500 animate-pulse shrink-0" />
                                  <span className="truncate max-w-[180px] md:max-w-[280px]" title={block.initiation_step}>
                                    {block.initiation_step}
                                  </span>
                                </span>
                              </div>
                            )}

                            {(baseHeight >= 100 || isExpanded) && !block.initiation_step && block.description && (
                              <p className="text-[11px] mt-1 opacity-75 line-clamp-2 leading-tight">
                                {block.description}
                              </p>
                            )}

                            <div className="mt-auto pt-1 flex items-center justify-between opacity-70">
                              <div className="flex items-center gap-1">
                                <span className="w-1 h-1 rounded-full bg-current"></span>
                                <span className="text-[9px] font-bold tracking-wider uppercase">{block.type}</span>
                              </div>
                              {recAudio && recAudio !== 'silence' && (
                                <span className="text-[9px] font-semibold uppercase tracking-wider opacity-60">
                                  ({recAudio.replace('_', ' ')})
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {/* Current Time Indicator Line */}
                      <div
                        className="absolute left-0 right-0 flex items-center z-20 pointer-events-none"
                        style={{ top: `${currentMinutesFromStart * scale}px` }}
                      >
                        <div className="w-2.5 h-2.5 rounded-full bg-indigo-500 dark:bg-indigo-400 -ml-1.25"></div>
                        <div className="flex-1 border-t border-dashed border-indigo-500 dark:border-indigo-400 opacity-60"></div>
                        <span className="absolute right-4 bg-indigo-50 dark:bg-indigo-950/80 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 px-2 py-0.5 rounded-md font-mono shadow-xs border border-indigo-200/50 dark:border-indigo-900/50">
                          {minutesToTimeString(currentMinutesFromStart)} (Current)
                        </span>
                      </div>
                    </div>

                  </div>
                </div>
              </div>

              {/* Right Column: Working Memory & Overflow */}
              <div className="w-full md:w-80 flex flex-col gap-4 overflow-y-auto min-h-0 pr-1 shrink-0">
                
                {/* Visual Overflow Drawer Card (Product Upgrade 2) */}
                {overflowTasks.length > 0 && (
                  <div className="bg-amber-50/90 dark:bg-amber-950/40 rounded-2xl border border-amber-200/80 dark:border-amber-900/40 p-5 shadow-xs">
                    <div className="flex justify-between items-center mb-2">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                        <h3 className="text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                          Overflow Drawer ({overflowTasks.length})
                        </h3>
                      </div>
                      <button
                        onClick={() => setIsOverflowOpen(!isOverflowOpen)}
                        className="text-[10px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider hover:underline cursor-pointer"
                      >
                        {isOverflowOpen ? 'Hide' : 'View'}
                      </button>
                    </div>

                    <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 mb-3 leading-relaxed">
                      Agent A capped active tasks at 8 cognitive points. These items were moved here to prevent overwhelm:
                    </p>

                    {isOverflowOpen && (
                      <ul className="space-y-2">
                        {overflowTasks.map((task, idx) => (
                          <li
                            key={idx}
                            className="flex justify-between items-center text-xs p-2.5 rounded-xl bg-white/80 dark:bg-zinc-900/80 text-amber-950 dark:text-amber-100 border border-amber-200/50 dark:border-amber-900/40"
                          >
                            <span className="font-medium truncate max-w-[170px]">{task.title}</span>
                            <button
                              onClick={() => addOverflowToSchedule(task.title)}
                              className="px-2 py-1 text-[10px] font-bold rounded-lg bg-amber-200/60 dark:bg-amber-900/60 hover:bg-amber-300 text-amber-900 dark:text-amber-200 transition-all cursor-pointer shrink-0"
                            >
                              + Schedule
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* Momentum Shelf (Wins Log) */}
                {completedBlockIds.size > 0 && (
                  <div className="bg-emerald-50/80 dark:bg-emerald-950/30 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/40 p-5 shadow-xs relative overflow-hidden shrink-0">
                    <div className="absolute top-[-20%] right-[-10%] w-[50%] h-[50%] rounded-full bg-emerald-400/10 blur-[40px] pointer-events-none" />
                    
                    <div className="flex justify-between items-center mb-3 relative z-10">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
                        <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
                          Momentum Shelf ({completedBlockIds.size} Wins)
                        </h3>
                      </div>
                      <button
                        onClick={() => setIsWinsShelfOpen(!isWinsShelfOpen)}
                        className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider hover:underline cursor-pointer"
                      >
                        {isWinsShelfOpen ? 'Hide' : 'View'}
                      </button>
                    </div>

                    {isWinsShelfOpen && (
                      <div className="flex flex-wrap gap-2 relative z-10">
                        {blocks.filter(b => completedBlockIds.has(b.id)).map(block => (
                          <div 
                            key={`win-${block.id}`}
                            className="text-[10px] font-bold px-2.5 py-1.5 rounded-lg bg-emerald-100/70 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/40 shadow-xs flex items-center gap-1.5"
                          >
                            <svg className="w-3 h-3 text-emerald-500 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                            <span className="truncate max-w-[120px]" title={block.title}>{block.title}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Mind Dump List */}
                <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800/80 p-6 shadow-xs">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-50 mb-1">
                    Working Memory Dump
                  </h3>
                  <p className="text-xs text-slate-400 dark:text-zinc-500 mb-4">
                    Unload thoughts here to clear working memory. Keep items off timeline until ready.
                  </p>
                  
                  <ul className="space-y-2">
                    {mindDumpsList.map((item) => (
                      <li 
                        key={item.id}
                        className="flex justify-between items-center text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950/40 text-slate-700 dark:text-zinc-300 border border-slate-100/50 dark:border-zinc-900/50"
                      >
                        <span>{item.text}</span>
                        <button
                          onClick={() => setMindDump(item.text)}
                          className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          Fill
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Focus Strategies Card */}
                <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200/80 dark:border-zinc-800/80 p-6 shadow-xs flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-50 mb-3">
                      ADHD Guardrails
                    </h3>
                    <div className="space-y-4">
                      <div className="flex gap-3">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 dark:bg-emerald-600 mt-1.5 shrink-0"></div>
                        <div>
                          <h4 className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                            Transition Cushions
                          </h4>
                          <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-0.5">
                            Buffer blocks allow your brain to wrap up state before physical location switches.
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-3">
                        <div className="w-1.5 h-1.5 rounded-full bg-indigo-400 dark:bg-indigo-600 mt-1.5 shrink-0"></div>
                        <div>
                          <h4 className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                            45/15 Chunking
                          </h4>
                          <p className="text-[11px] text-slate-400 dark:text-zinc-500 mt-0.5">
                            Tasks &gt; 45m are broken down with required rest intervals to protect working memory.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 border-t border-slate-100 dark:border-zinc-900 mt-6 text-[11px] text-slate-400 dark:text-zinc-500 flex items-center justify-between">
                    <span>Designed for Cognitive Flow</span>
                    <span className="w-2 h-2 rounded-full bg-emerald-400 dark:bg-emerald-600 animate-pulse"></span>
                  </div>
                </div>

              </div>
            </main>

            {/* Sticky Bottom Schedule Bar */}
            <div className="fixed bottom-0 left-0 right-0 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md border-t border-slate-200/80 dark:border-zinc-900/80 py-4 px-6 flex justify-center z-30 shadow-lg">
              <form onSubmit={handleAddBlock} className="w-full max-w-2xl flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className={`p-2.5 rounded-xl border transition-all flex items-center justify-center cursor-pointer shrink-0 shadow-xs ${
                    isListening 
                      ? 'bg-rose-100 border-rose-300 text-rose-600 dark:bg-rose-900/40 dark:border-rose-700/60 dark:text-rose-400 animate-pulse' 
                      : 'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200 dark:bg-zinc-900 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800'
                  }`}
                  title={isListening ? "Listening... (Click to stop)" : "Hands-free voice scheduling"}
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                  </svg>
                </button>
                <div className="flex-1 relative">
                  <input
                    type="text"
                    id="mindDumpInput"
                    value={mindDump}
                    onChange={(e) => setMindDump(e.target.value)}
                    placeholder={isListening ? "Listening (auto-submits on silence)..." : "Type task or thoughts (e.g., 'Study organic chemistry for 2 hours')..."}
                    className={`w-full border focus:outline-hidden text-sm px-4 py-2.5 rounded-xl transition-all shadow-2xs ${
                      isListening 
                        ? 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-950/20 dark:border-rose-900/40 dark:text-rose-100 placeholder-rose-400/70 dark:placeholder-rose-500/70 focus:border-rose-400' 
                        : 'bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 focus:border-indigo-400 dark:focus:border-indigo-600 text-slate-800 dark:text-zinc-200 placeholder-slate-400 dark:placeholder-zinc-500'
                    }`}
                  />
                </div>
                <button
                  type="submit"
                  className="bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-all font-semibold text-sm px-5 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer shadow-xs active:scale-[0.98] shrink-0"
                >
                  <span>Schedule</span>
                </button>
              </form>
            </div>
          </>
        )}

      </div>
    </div>
  );
}

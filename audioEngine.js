// audioEngine.js - Lightweight Web Audio API Synthesizer for Ambient Dopamine Audio

class DopamineAudioEngine {
  constructor() {
    this.audioCtx = null;
    this.activeNodes = [];
    this.currentTrack = 'silence';
    this.volume = 0.5;
    this.gainNode = null;
    this.isPlaying = false;
    this.onTrackChangeCallback = null;
  }

  initContext() {
    if (!this.audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioContextClass();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
  }

  setOnTrackChange(callback) {
    this.onTrackChangeCallback = callback;
  }

  stop() {
    this.activeNodes.forEach(node => {
      try {
        if (node.stop) node.stop();
        if (node.disconnect) node.disconnect();
      } catch (e) {}
    });
    this.activeNodes = [];
    this.currentTrack = 'silence';
    this.isPlaying = false;
    if (this.onTrackChangeCallback) {
      this.onTrackChangeCallback('silence', false);
    }
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setTargetAtTime(this.volume, this.audioCtx.currentTime, 0.05);
    }
  }

  playTrack(trackName) {
    this.initContext();
    this.stop();

    if (!trackName || trackName === 'silence') {
      return;
    }

    this.currentTrack = trackName;
    this.isPlaying = true;

    this.gainNode = this.audioCtx.createGain();
    this.gainNode.gain.setValueAtTime(this.volume, this.audioCtx.currentTime);
    this.gainNode.connect(this.audioCtx.destination);

    if (trackName === 'brown_noise') {
      this.playBrownNoise();
    } else if (trackName === 'upbeat_lofi') {
      this.playUpbeatLofi();
    } else if (trackName === 'nature_ambient') {
      this.playNatureAmbient();
    }

    if (this.onTrackChangeCallback) {
      this.onTrackChangeCallback(trackName, true);
    }
  }

  togglePlayPause() {
    if (this.isPlaying) {
      this.stop();
    } else if (this.currentTrack && this.currentTrack !== 'silence') {
      this.playTrack(this.currentTrack);
    } else {
      this.playTrack('brown_noise');
    }
  }

  playBrownNoise() {
    // Generate 5 seconds of brown noise buffer (smooth low rumble)
    const bufferSize = this.audioCtx.sampleRate * 5;
    const buffer = this.audioCtx.createBuffer(1, bufferSize, this.audioCtx.sampleRate);
    const output = buffer.getChannelData(0);
    let lastOut = 0.0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      output[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = output[i];
      output[i] *= 3.5;
    }

    const noiseSource = this.audioCtx.createBufferSource();
    noiseSource.buffer = buffer;
    noiseSource.loop = true;

    const filter = this.audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, this.audioCtx.currentTime);

    noiseSource.connect(filter);
    filter.connect(this.gainNode);
    noiseSource.start();

    this.activeNodes.push(noiseSource, filter);
  }

  playUpbeatLofi() {
    const bpm = 75;
    const stepTime = 60 / bpm / 2;
    
    // Smooth chill chords
    const chords = [
      [174.61, 220.00, 261.63, 329.63], // Fmaj7
      [130.81, 164.81, 196.00, 246.94], // Cmaj7
      [146.83, 174.61, 220.00, 261.63], // Dm7
      [110.00, 130.81, 164.81, 196.00], // Am7
    ];

    let chordIdx = 0;

    const playStep = () => {
      if (this.currentTrack !== 'upbeat_lofi' || !this.isPlaying) return;

      const now = this.audioCtx.currentTime;
      const currentChord = chords[chordIdx % chords.length];

      currentChord.forEach(freq => {
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();
        const filter = this.audioCtx.createBiquadFilter();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(500, now);

        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + stepTime * 3.5);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.gainNode);

        osc.start(now);
        osc.stop(now + stepTime * 4);
        this.activeNodes.push(osc, gain, filter);
      });

      chordIdx++;
    };

    playStep();
    const intervalId = setInterval(playStep, stepTime * 3500);
    this.activeNodes.push({ stop: () => clearInterval(intervalId) });
  }

  playNatureAmbient() {
    const bufferSize = this.audioCtx.sampleRate * 5;
    const buffer = this.audioCtx.createBuffer(1, bufferSize, this.audioCtx.sampleRate);
    const output = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      output[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      output[i] *= 0.11;
      b6 = white * 0.115926;
    }

    const noiseSource = this.audioCtx.createBufferSource();
    noiseSource.buffer = buffer;
    noiseSource.loop = true;

    const filter = this.audioCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650, this.audioCtx.currentTime);
    filter.Q.setValueAtTime(0.6, this.audioCtx.currentTime);

    noiseSource.connect(filter);
    filter.connect(this.gainNode);
    noiseSource.start();

    this.activeNodes.push(noiseSource, filter);
  }
}

export const audioEngine = new DopamineAudioEngine();

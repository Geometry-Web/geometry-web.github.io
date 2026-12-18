window.SongDB = {
  db: null,
  init: function() {
    if (this.db) return Promise.resolve();
    if (this.pending) return this.pending;
    this.pending = new Promise((resolve, reject) => {
      const req = indexedDB.open("GDSongDB", 1);
      req.onupgradeneeded = e => {
        e.target.result.createObjectStore("songs");
      };
      req.onsuccess = e => {
        this.db = e.target.result;
        this.db.onversionchange = () => {
          this.db.close();
          this.db = null;
        };
        resolve();
      };
      req.onerror = () => reject(req.error);
    }).finally(() => { this.pending = null; });
    return this.pending;
  },
  save: async function(id, arrayBuffer) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction("songs", "readwrite");
      const store = tx.objectStore("songs");
      store.put(arrayBuffer, String(id));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  },
  load: async function(id) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction("songs", "readonly");
      const store = tx.objectStore("songs");
      const req = store.get(String(id));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  delete: async function(id) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction("songs", "readwrite");
      const store = tx.objectStore("songs");
      const req = store.delete(String(id));
      req.onsuccess = resolve;
      req.onerror = () => reject(req.error);
    });
  },
  isDownloaded: async function(id) {
    await this.init();
    return new Promise((resolve) => {
      const tx = this.db.transaction("songs", "readonly");
      const store = tx.objectStore("songs");
      const req = store.count(String(id));
      req.onsuccess = () => resolve(req.result > 0);
      req.onerror = () => resolve(false);
    });
  }
};

class AudioManager {
  constructor(scene) {
    this._scene = scene;
    this._music = null;
    this._userMusicVol = localStorage.getItem("userMusicVol") ?? 1;
    this._meteringEnabled = false;
    this._analyser = null;
    this._meterBuffer = null;
    this._meterValue = 0.1;
    this._lastAudio = 0.1;
    this._lastPeak = 0;
    this._silenceCounter = 0;
    this._pendingMusicLoadKey = null;
    this._pendingMusicLoadOffset = 0;
    this._pendingMusicFadeDuration = null;
    this._missingMusicWarned = new Set();
    this._pendingOnlineSongLoadKey = null;
    this._pendingOnlineSongLoadOffset = 0;
    this._pendingOnlineSongFadeDuration = null;
  }
  _effectiveVolume() {
    return this._userMusicVol * 0.8;
  }
  get musicPlaying() {
    return !!this._pendingMusicLoadKey || !!this._pendingOnlineSongLoadKey || this.isplaying();
  }
  _getLevelSongStartOffset() {
    const rawOffset = window.settingsMap?.["kA13"] ?? 0;
    const parsedOffset = Number(rawOffset);
    return Number.isFinite(parsedOffset) ? parsedOffset : 0;
  }
  _shouldUsePracticeSong() {
    return !!(this._scene?._practicedMode?.practiceMode && !window.practiceMusicSync);
  }
  _theme(key) {
    return window.WD.loadTheme(this._scene, key).catch(error => {
      console.warn("Could not load music", key, error);
      return null;
    });
  }
  // Start decoding as the room fades in. Closing it during a slow download
  // must not let a late track play over the menu or The Challenge.
  roomMusic(key) {
    const ready = this._theme(key);
    let sound, cancelled = false;
    return {
      play: async () => {
        if (!await ready || cancelled) return;
        sound = this._scene.sound.add(key, { loop: true, volume: this._effectiveVolume() });
        sound.play();
      },
      stop() { cancelled = true; sound?.stop(); },
      destroy() { cancelled = true; sound?.destroy(); }
    };
  }
  _pauseIfNeeded() {
    if (this._scene._paused || this._scene._editorPlaytestPaused || globalThis.document?.hidden) this.pauseMusic();
  }
  _loadPracticeMusic() {
    const key = "StayInsideMe";
    if (this._pendingMusicLoadKey === key) return;
    this._pendingOnlineSongLoadKey = null;
    this._pendingMusicLoadKey = key;
    this._theme(key).then(loaded => {
      if (this._pendingMusicLoadKey !== key) return;
      this._pendingMusicLoadKey = null;
      if (!loaded || !this._shouldUsePracticeSong() || this._scene._menuActive) return;
      this.startMusic();
      this._pauseIfNeeded();
    });
  }
  _getOfficialSongAudioPath(songKey = window.currentlevel?.[0]) {
    if (!songKey || !Array.isArray(window.allLevels)) return null;

    const currentLevel = Array.isArray(window.currentlevel) ? window.currentlevel : null;
    if (currentLevel && currentLevel[0] === songKey && currentLevel[4]) {
      return "assets/sound/music/" + currentLevel[4] + ".mp3";
    }

    const levelEntry = window.allLevels.find(level => level && level[0] === songKey);
    if (!levelEntry) return null;

    const fileName = levelEntry[4] || String(levelEntry[1] || songKey).replaceAll(" ", "");
    return "assets/sound/music/" + fileName + ".mp3";
  }
  _loadMissingOfficialSong(songKey, startPosOffset = 0, fadeDuration = null) {
    const audioPath = this._getOfficialSongAudioPath(songKey);
    const loader = this._scene?.load;

    if (!audioPath || !loader || !this._scene?.cache?.audio) {
      if (songKey && !this._missingMusicWarned.has(songKey)) {
        console.warn("Missing audio cache and no official song path found for", songKey);
        this._missingMusicWarned.add(songKey);
      }
      return false;
    }

    if (this._pendingMusicLoadKey === songKey) {
      this._pendingMusicLoadOffset = startPosOffset;
      this._pendingMusicFadeDuration = fadeDuration;
      return true;
    }

    this._pendingMusicLoadKey = songKey;
    this._pendingMusicLoadOffset = startPosOffset;
    this._pendingMusicFadeDuration = fadeDuration;

    const playAfterLoad = () => {
      loader.off("loaderror", clearFailedLoad);
      if (this._pendingMusicLoadKey !== songKey) return;
      const shouldPlay = window.currentlevel?.[0] === songKey;
      const nextOffset = this._pendingMusicLoadOffset;
      const nextFadeDuration = this._pendingMusicFadeDuration;

      this._pendingMusicLoadKey = null;
      this._pendingMusicLoadOffset = 0;
      this._pendingMusicFadeDuration = null;

      if (!shouldPlay || !this._scene.cache.audio.exists(songKey)) return;

      if (nextFadeDuration !== null && nextFadeDuration !== undefined) {
        this.fadeInMusic(nextFadeDuration, nextOffset);
      } else {
        this.startMusic(nextOffset);
      }
      this._pauseIfNeeded();
    };

    const clearFailedLoad = (file) => {
      if (file && file.key !== songKey) return;
      if (this._pendingMusicLoadKey === songKey) {
        this._pendingMusicLoadKey = null;
        this._pendingMusicLoadOffset = 0;
        this._pendingMusicFadeDuration = null;
      }
      console.warn("Failed to load official song audio", songKey, audioPath);
    };

    try {
      loader.audio(songKey, audioPath);
      loader.once("complete", playAfterLoad);
      loader.on("loaderror", clearFailedLoad);
      if (!loader.isLoading()) {
        loader.start();
      }
      return true;
    } catch (err) {
      loader.off("complete", playAfterLoad);
      loader.off("loaderror", clearFailedLoad);
      clearFailedLoad({ key: songKey });
      console.warn("Failed to queue official song audio", songKey, audioPath, err);
      return false;
    }
  }
  _loadMissingOnlineSong(songKey, startPosOffset = 0, fadeDuration = null) {
    const match = String(songKey || "").match(/^ng_song_(\d+)$/);
    const songId = match ? match[1] : null;
    const soundMgr = this._scene?.game?.sound;
    const ctx = soundMgr?.context;
    if (!songId || !ctx || !window.SongDB) {
      return false;
    }

    if (this._pendingOnlineSongLoadKey === songKey) {
      this._pendingOnlineSongLoadOffset = startPosOffset;
      this._pendingOnlineSongFadeDuration = fadeDuration;
      return true;
    }

    // Restart can queue the same song before the old decode resolves.
    const request = this._onlineRequest = {};
    this._pendingOnlineSongLoadKey = songKey;
    this._pendingOnlineSongLoadOffset = startPosOffset;
    this._pendingOnlineSongFadeDuration = fadeDuration;

    (async () => {
      try {
        // A downloaded song must work even when the metadata service is offline.
        // IndexedDB returns a fresh ArrayBuffer, safe to transfer to the decoder.
        const arrayBuf = await window.SongDB.load(songId);
        if (this._onlineRequest !== request || this._pendingOnlineSongLoadKey !== songKey) return;
        if (!arrayBuf) throw new Error("Song not downloaded manually");
        const decoded = await ctx.decodeAudioData(arrayBuf);

        if (this._onlineRequest !== request || this._pendingOnlineSongLoadKey !== songKey) return;

        const nextOffset = this._pendingOnlineSongLoadOffset;
        const nextFadeDuration = this._pendingOnlineSongFadeDuration;

        this._pendingOnlineSongLoadKey = null;
        this._pendingOnlineSongLoadOffset = 0;
        this._pendingOnlineSongFadeDuration = null;

        const level = window.currentlevel;
        if (!Array.isArray(level) || level[0] !== songKey) return;
        let info;
        try { info = JSON.parse(localStorage.getItem("wd.track." + songId)); } catch {}
        const sameSong = window._onlineSongKey === songKey;
        window._onlineSongBuffer = decoded;
        window._onlineSongKey = songKey;
        window._onlineSongTitle = info?.name || (sameSong && window._onlineSongTitle) || `Song #${songId}`;
        window._onlineSongArtist = info?.artist || (sameSong && window._onlineSongArtist) || "Unknown";
        level[3] = ["Local", window._onlineSongArtist];
        if (nextFadeDuration !== null && nextFadeDuration !== undefined) {
          this.fadeInMusic(nextFadeDuration, nextOffset);
        } else {
          this.startMusic(nextOffset);
        }
        this._pauseIfNeeded();

        // Older downloads may have no saved title. Backfill it off the playback path.
        if (!info?.name && window.WD?.songInfo && globalThis.navigator?.onLine) {
          window.WD.songInfo(songId).then(track => {
            if (window.currentlevel !== level || window._onlineSongBuffer !== decoded) return;
            window._onlineSongTitle = track.name;
            window._onlineSongArtist = track.artist;
            level[3] = ["Local", track.artist];
          }).catch(() => {});
        }
      } catch (err) {
        if (this._onlineRequest !== request) return;
        if (this._pendingOnlineSongLoadKey === songKey) {
          this._pendingOnlineSongLoadKey = null;
          this._pendingOnlineSongLoadOffset = 0;
          this._pendingOnlineSongFadeDuration = null;
        }
        console.warn("Failed to load online song audio", songKey, err);
      }
    })();

    return true;
  }
  syncGameplay(seconds) {
    // Advance once per simulated frame, before time warp changes movement.
    // Keep load delays and a suspended AudioContext out of the song clock.
    if (!Number.isFinite(seconds) || seconds <= 0 || this._shouldUsePracticeSong()) return;
    if (this._scene._paused || this._scene._editorPlaytestPaused) return;
    const rate = this._scene._level?._wdEffects?.audio?.main?.rate;
    if (Number.isFinite(rate)) seconds *= rate;
    if (this._pendingMusicLoadKey) this._pendingMusicLoadOffset += seconds;
    if (this._pendingOnlineSongLoadKey) this._pendingOnlineSongLoadOffset += seconds;
    const track = this._music;
    if (!track?.isPlaying || track.key !== window.currentlevel?.[0] || this._songClock == null) return;
    this._songClock += seconds;
    this._syncDelay -= seconds;
    if (this._syncDelay > 0) return;
    this._syncDelay = 0.4;
    const length = track.duration;
    if (!(length > 0) || !Number.isFinite(track.seek)) return;
    const target = track.loop ? this._songClock % length : this._songClock;
    if (target < 0 || target >= length - .02) return;
    const diff = Math.abs(track.seek-target);
    const drift = track.loop ? Math.min(diff, length-diff) : diff;
    if (drift > .12) track.seek = target;
  }
  _disposeMusic() {
    const previous = this._music;
    this._music = null;
    this._musicPlaying = false;
    if (!previous) return;
    this._scene.tweens?.killTweensOf(previous);
    if (previous.pendingRemove) return;
    previous.stop();
    previous.destroy();
  }
  startMusic(StartPosOffset = 0) {
    this._songClock = Math.max(0,this._getLevelSongStartOffset() + StartPosOffset);
    this._syncDelay = .4;
    let savedPosition = 0;
    let savedKey = null;
    if (this._music && this._music.isPlaying) {
      savedPosition = this._music.seek || 0;
      savedKey = this._music.key;
    }  
    this._disposeMusic();
    if (this._shouldUsePracticeSong()) {
      const practiceSongKey = "StayInsideMe";
      if (!this._scene.cache.audio.exists(practiceSongKey)) return this._loadPracticeMusic();
      this._music = this._scene.sound.add(practiceSongKey, {
        loop: true,
        volume: this._effectiveVolume()
      });
      this._music.play();
      if (savedKey === practiceSongKey && savedPosition > 0) {
        this._music.seek = savedPosition;
      }
      this._setupAnalyser();
      this._musicPlaying = true;
      return;
    }
    if (this._pendingMusicLoadKey === "StayInsideMe") this._pendingMusicLoadKey = null;
    if (window._onlineSongBuffer?.duration && window._onlineSongKey === window.currentlevel?.[0]) {
      const startOffset = this._getLevelSongStartOffset();
      this._playOnlineBuffer(window._onlineSongBuffer, startOffset + StartPosOffset);
      this._setupAnalyser();
      this._musicPlaying = true;
      return;
    }
    const _songKey = window.currentlevel?.[0];
    if (!_songKey) {
      this._setupAnalyser();
      return;
    }
    if (!this._scene.cache.audio.exists(_songKey)) {
      if (/^ng_song_\d+$/.test(String(_songKey)) ? this._loadMissingOnlineSong(_songKey, StartPosOffset) : this._loadMissingOfficialSong(_songKey, StartPosOffset)) {
        this._setupAnalyser();
        return;
      }
      this._setupAnalyser();
      return;
    }
    this._music = this._scene.sound.add(_songKey, {
      loop: false,
      volume: this._effectiveVolume()
    });
    this._music.play();
    this._music.seek = Math.min(this._songClock, Math.max(0,this._music.duration-.01));
    this._setupAnalyser();
    this._musicPlaying = true;
  }
  _playOnlineBuffer(audioBuffer, startOffset = 0) {
    const soundMgr = this._scene.game.sound;
    const ctx = soundMgr.context;
    if (!ctx) return;
    if (this._onlineSource) {
      try { this._onlineSource.stop(); } catch(e) {}
      try { this._onlineSource.disconnect(); } catch(e) {}
      this._onlineSource = null;
    }
    if (ctx.state === 'suspended') { ctx.resume(); }
    const gainNode = ctx.createGain();
    gainNode.gain.value = this._effectiveVolume();
    const dest = soundMgr.masterVolumeNode || soundMgr.destination || ctx.destination;
    gainNode.connect(dest);
    const safeOffset = Math.max(0, startOffset) % audioBuffer.duration;
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.loop = true;
    let currentSpeed = window.speedHack || 1;
    if (source && source.playbackRate) {
    source.playbackRate.setValueAtTime(currentSpeed, ctx.currentTime);
    }
    source.connect(gainNode);
    source.start(0, safeOffset);
    this._onlineSource = source;
    this._onlineGain   = gainNode;
    let _isPlaying = true;
    let _isPaused  = false;
    let _pauseOffset = safeOffset;
    let _startedAt   = ctx.currentTime;
    const self = this;
    const _stopSource = (src) => {
      try { src.stop();       } catch(e) {}
      try { src.disconnect(); } catch(e) {}
    };
    const position = () => (_pauseOffset + (_isPlaying ? (ctx.currentTime - _startedAt)*currentSpeed : 0)) % audioBuffer.duration;
    const musicObj = {
      get seek() { return position(); },
      set seek(seconds) {
        const active = _isPlaying;
        if (active) musicObj.pause();
        _pauseOffset = Math.max(0,seconds) % audioBuffer.duration;
        if (active) musicObj.resume();
      },
      setRate(rate) {
        if (rate === currentSpeed) return;
        _pauseOffset = position();
        _startedAt = ctx.currentTime;
        currentSpeed = rate;
        self._onlineSource?.playbackRate.setValueAtTime(rate,ctx.currentTime);
      },
      duration: audioBuffer.duration,
      loop: true,
      get isPlaying() { return _isPlaying; },
      get isPaused()  { return _isPaused;  },
      key: window.currentlevel?.[0] || window._onlineSongKey || "online",
      stop: () => {
        _isPlaying = false;
        _isPaused  = false;
        _stopSource(self._onlineSource || source);
        try { gainNode.disconnect(); } catch(e) {}
        self._onlineSource = null;
        self._onlineGain = null;
      },
      destroy: () => { musicObj.stop(); },
      pause: () => {
        if (!_isPlaying || _isPaused) return;
        _pauseOffset = position();
        _stopSource(self._onlineSource);
        self._onlineSource = null;
        _isPlaying = false;
        _isPaused  = true;
      },
      resume: () => {
        if (!_isPaused) return;
        const newSrc = ctx.createBufferSource();
        newSrc.buffer = audioBuffer;
        newSrc.loop = true;
        newSrc.playbackRate.setValueAtTime(currentSpeed, ctx.currentTime);
        newSrc.connect(gainNode);
        newSrc.start(0, _pauseOffset);
        self._onlineSource = newSrc;
        _startedAt  = ctx.currentTime;
        _isPlaying  = true;
        _isPaused   = false;
      },
      setLoop: () => {},
      get volume() { return gainNode.gain.value; },
      set volume(v) { gainNode.gain.value = v; }
    };

    this._music = musicObj;
  }
  startMenuMusic() {
    this._songClock = null;
    this._pendingMusicLoadKey = this._pendingOnlineSongLoadKey = null;
    this._disposeMusic();
    this._music = this._scene.sound.add("menu_music", {
      loop: true,
      volume: this._effectiveVolume()
    });
    this._music.play();
    this._setupAnalyser();
    this._musicPlaying = true;
  }
  stopMusic() {
    this._songClock = null;
    this._pendingMusicLoadKey = this._pendingOnlineSongLoadKey = null;
    if (this._music) {
      this._music.stop();
    }
    this._musicPlaying = false;
  }
  isplaying() {
    return this._music != null && this._music.isPlaying != false;
  }
  pauseMusic() {
    if (this._music && this._music.isPlaying) {
      this._music.pause();
    }
  }
  resumeMusic() {
    if (this._music && this._music.isPaused) {
      this._music.resume();
    }
  }
  getUserMusicVolume() {
    return this._userMusicVol;
  }
  setUserMusicVolume(newVolume) {
    this._userMusicVol = newVolume;
    localStorage.setItem("userMusicVol", newVolume);
    if (this._music) {
      this._music.volume = this._effectiveVolume();
    }
  }
  getMusicVolume() {
    return this._effectiveVolume();
  }
  setMusicVolume(newVolume) {
    this.setUserMusicVolume(newVolume / 0.8);
  }
  fadeInMusic(durationMillis = 1000, startPosOffset = 0) {
    this._songClock = Math.max(0, this._getLevelSongStartOffset() + startPosOffset);
    this._syncDelay = .4;
    this._disposeMusic();
    if (this._shouldUsePracticeSong()) {
      this.startMusic();
      return;
    }
    
    if (window._onlineSongBuffer?.duration && window._onlineSongKey === window.currentlevel?.[0]) {
      this._playOnlineBuffer(window._onlineSongBuffer, this._songClock);
      if (this._onlineGain) {
        this._onlineGain.gain.value = this._effectiveVolume();
      }
      this._setupAnalyser();
      this._musicPlaying = true;
      return;
    }

    const songKey = window.currentlevel?.[0];
    if (!songKey) {
      this._setupAnalyser();
      return;
    }

    if (!this._scene.cache.audio.exists(songKey)) {
      if (/^ng_song_\d+$/.test(String(songKey)) ? this._loadMissingOnlineSong(songKey, startPosOffset, durationMillis) : this._loadMissingOfficialSong(songKey, startPosOffset, durationMillis)) {
        this._setupAnalyser();
        return;
      }
      this._setupAnalyser();
      return;
    }

    this._music = this._scene.sound.add(songKey, {
      loop: true,
      volume: 0
    });
    this._music.play();
    if (this._music.duration > 0) this._music.seek = this._songClock % this._music.duration;
    this._setupAnalyser();
    this._scene.tweens.add({
      targets: this._music,
      volume: this._effectiveVolume(),
      duration: durationMillis
    });
    this._musicPlaying = true;
  }
  fadeOutMusic(durationMillis = 1500) {
    if (this._music && this._music.isPlaying) {
      this._music.setLoop(false);
      this._scene.tweens.add({
        targets: this._music,
        volume: 0,
        duration: durationMillis,
        onComplete: () => {
          if (this._music) {
            this._music.stop();
          }
        }
      });
    }
  }
  playEffect(soundEffect, volumeObj = {}) {
    if (this._scene.sound.context && this._scene.cache.audio.exists(soundEffect)) {
      const soundObject = this._scene.sound.add(soundEffect);
      const rawBaseVolume = volumeObj && Object.prototype.hasOwnProperty.call(volumeObj, "volume")
        ? Number(volumeObj.volume)
        : 1;
      const rawSfxVolume = Number(this._scene?._sfxVolume ?? localStorage.getItem("userSfxVol") ?? 1);
      const baseVolume = Number.isFinite(rawBaseVolume) ? rawBaseVolume : 1;
      const sfxVolume = Number.isFinite(rawSfxVolume) ? rawSfxVolume : 1;
      soundObject.once("complete", () => soundObject.destroy());
      soundObject.play({
        volume: Math.max(0, baseVolume * sfxVolume)
      });
    }
  }
  _setupAnalyser() {
    if (this._analyser) return;
    const audioContext = this._scene.sound.context;
    if (audioContext) {
      this._analyser = audioContext.createAnalyser();
      this._analyser.fftSize = 2048;
      this._meterBuffer = new Float32Array(this._analyser.fftSize);
      this._scene.sound.masterVolumeNode.connect(this._analyser);
      this._meteringEnabled = true;
    }
  }
  _ensureCorrectMusicMode() {
    if (this._scene?._practiceMusicSyncChangePendingUntilRestart) return;
    if (this._pendingMusicLoadKey || this._pendingOnlineSongLoadKey) return;
    if (!this._music) return;
    const expectedSongKey = this._shouldUsePracticeSong() ? "StayInsideMe" : window.currentlevel?.[0];
    const currentSongKey = this._music?.key || (this._onlineSource ? window._onlineSongKey : null);
    if (currentSongKey !== expectedSongKey) {
      const offset = typeof this._scene._getCurrentMusicSyncOffset === "function"
        ? this._scene._getCurrentMusicSyncOffset()
        : this._scene._getStartPosMusicOffset();
      this.startMusic(offset);
    }
  }
  update(timeSeconds) {
    if (!this._meteringEnabled || !this._analyser) {
      return;
    }
    this._analyser.getFloatTimeDomainData(this._meterBuffer);
    let biggestBuf = 0;
    for (let index = 0; index < this._meterBuffer.length; index++) {
      let buf = Math.abs(this._meterBuffer[index]);
      if (buf > biggestBuf) {
        biggestBuf = buf;
      }
    }
    const volume = this._effectiveVolume();
    if (volume > 0) {
      biggestBuf /= volume;
    }
    this._meterValue = 0.1 + biggestBuf;
    const timeMinutes = timeSeconds * 60;
    if (this._silenceCounter < 3 || this._meterValue < this._lastAudio * 1.1 || this._meterValue < this._lastPeak * 0.95 && this._lastAudio > this._lastPeak * 0.2) {
      this._meterValue = this._lastAudio * Math.pow(0.92, timeMinutes);
    } else {
      this._silenceCounter = 0;
      this._lastPeak = this._meterValue;
      this._meterValue *= Math.pow(1.46, timeMinutes);
    }
    if (this._meterValue <= 0.1) {
      this._lastPeak = 0;
    }
    this._lastAudio = this._meterValue;
    this._silenceCounter++;
  }
  getMeteringValue() {
    return this._meterValue;
  }
  reset() {
    this._meterValue = 0.1;
    this._lastAudio = 0.1;
    this._lastPeak = 0;
    this._silenceCounter = 0;
    this._pendingMusicLoadKey = null;
    this._pendingMusicLoadOffset = 0;
    this._pendingMusicFadeDuration = null;
    this._pendingOnlineSongLoadKey = null;
    this._pendingOnlineSongLoadOffset = 0;
    this._pendingOnlineSongFadeDuration = null;
    this.stopMusic();
  }
}

// Loaded before the engine reads icons, settings or saved levels. Keep the
// original guest keys intact and bind a running game to a single player.
(() => {
  const activeKey = 'wd.activePlayer';
  // Account keys are SHA-256 digests of verified provider IDs. No usernames
  // or provider tokens are used as localStorage or IndexedDB identifiers.
  const valid = id => id === '' || (typeof id === 'string' && /^[a-f0-9]{64}$/.test(id));
  const playerKeys = new Set([
    'playerName', 'wd.displayName', 'wd.publicProfile',
    'created_levels', 'gd_saved_online_levels', 'wd.customSaves',
    'gd_completedSet', 'gd_completedLevels', 'gd_totalAttempts', 'gd_totalJumps',
    'gd_totalDeaths', 'gd_totalsecretcoins', 'gd_totalusercoins',
    'wd.awards', 'wd.diamondsSpent', 'wd.openedChests', 'wd.paths',
    'wd.quests', 'wd.questDiamonds', 'wd.wraithCodes',
    'customCubeIconSrc', 'iconMainColor', 'iconSecondaryColor', 'iconGlowColor',
    'iconGlowEnabled', 'iconExplode', 'iconSlowRobotRun', 'iconFastRobotRun',
    'iconFastSpiderRun', 'iconCurrentPlayer', 'iconCurrentShip', 'iconCurrentBall',
    'iconCurrentWave', 'iconCurrentSpider', 'iconCurrentBird', 'iconCurrentSwing',
    'iconCurrentRobot', 'iconCurrentTrail', 'iconCurrentShipFire', 'iconCurrentDeathEffect',
  ]);
  const perLevel = /^(?:bestPercent|practiceBestPercent|levelAttempts|levelJumps|viewedLevel|gd_secretCoins|gd_userCoins)_/;
  const scope = key => typeof key === 'string' && (playerKeys.has(key) ||
    (perLevel.test(key) && /^[a-zA-Z0-9_-]{1,128}$/.test(key.replace(perLevel, ''))));

  function select(id) {
    if (!valid(id)) throw new TypeError('Invalid player ID.');
    if (id) localStorage.setItem(activeKey, id);
    else localStorage.removeItem(activeKey);
    // The caller reloads after switching. Delayed writes from this tab keep
    // going to the old player until the page is replaced.
  }

  function forPlayer(id) {
    if (!valid(id)) throw new TypeError('Invalid player ID.');
    const prefix = id ? 'wd.player.' + id + '.' : '';
    const storedKey = key => {
      if (typeof key !== 'string' || key.startsWith('wd.player.') || key === activeKey)
        throw new TypeError('Invalid player storage key.');
      // Keep unusual legacy level IDs isolated even when they are excluded
      // from cloud saves. Device settings and caches retain their old keys.
      return playerKeys.has(key) || perLevel.test(key) ? prefix + key : key;
    };
    return Object.freeze({
      id, scope, select, forPlayer,
      dbName: base => id ? base + '.' + id : base,
      getItem: key => localStorage.getItem(storedKey(key)),
      setItem: (key, value) => localStorage.setItem(storedKey(key), value),
      removeItem: key => localStorage.removeItem(storedKey(key)),
      keys() {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) {
          const raw = localStorage.key(i);
          if (!raw?.startsWith(prefix)) continue;
          const key = raw.slice(prefix.length);
          if (scope(key)) keys.push(key);
        }
        return keys.sort();
      },
    });
  }

  const saved = localStorage.getItem(activeKey);
  window.WDStore = forPlayer(valid(saved) ? saved : '');
})();

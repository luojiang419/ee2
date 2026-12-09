const resourceNames = ['Food', 'Wood', 'Stone', 'Gold', 'Tin', 'Iron', 'Saltpeter', 'Oil', 'Uranium'];
const statisticKeys = ['gameScore', 'militaryScore', 'economyScore', 'imperialScore', 'totalScore',
  'goldFromTrade', 'techResourceCollected', 'techResourceStolen', 'territoriesConquered',
  'regionPowerUsed', 'veteranUpgradesBought', 'eliteUpgradesBought', 'mouseClicks', 'hotkeysPressed',
  'flagsEarned', 'flagPossessionSeconds', 'flagTechsResearched', 'militaryCrownSeconds',
  'economyCrownSeconds', 'imperialCrownSeconds', 'unitsProduced', 'unitsKilled', 'killedCost',
  'lostCost', 'unitsConverted', 'numHeroes', 'numArmiesFormed', 'numVassals', 'landTradeUnits',
  'seaTradeUnits', 'lastTradeTime', 'alliancesMade', 'alliancesBroken', 'warplansSent',
  'warplansReceived', 'tributeGiven', 'tributeReceived', 'researchedTechs',
  'startingMilitaryTechs', 'startingEconomyTechs', 'startingImperialTechs', 'epochEntries',
  'crownPossessionSeconds', 'timeSpentInFullmap', 'gameTimeLost', 'gameTimeResigned', 'fealtySwornAt',
  'civilianCount', 'militaryCount', 'populationCount', 'buildingCount', 'tradeRouteCount',
  'currentEpochRaw', 'populationUsed', 'unitTributeGiven', 'unitTributeReceived',
  'resourceTributeGiven', 'resourceTributeReceived'];

function validNumber(value, minimum = 0) {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum;
}

export function normalize(packet) {
  if (packet?.schemaVersion !== 1 || typeof packet.matchId !== 'string' || !/^[a-f0-9]{64}$/.test(packet.matchId)) throw new Error('Invalid match identity');
  if (!Number.isSafeInteger(packet.sequence) || packet.sequence < 1 || !validNumber(packet.gameSeconds)) throw new Error('Invalid sequence or game time');
  if (!/^[A-F0-9]{64}$/.test(packet.executableHash || '') || !['playing', 'endgame'].includes(packet.phase)) throw new Error('Invalid source');
  if ((packet.mapWidth !== undefined || packet.mapHeight !== undefined) &&
      (!Number.isInteger(packet.mapWidth) || !Number.isInteger(packet.mapHeight) ||
       packet.mapWidth < 1 || packet.mapWidth > 4096 || packet.mapHeight < 1 || packet.mapHeight > 4096)) {
    throw new Error('Invalid map dimensions');
  }
  if (!Array.isArray(packet.players) || packet.players.length < 2 || packet.players.length > 10) throw new Error('Invalid players');
  const slots = new Set();
  const players = packet.players.map((player) => {
    if (!Number.isInteger(player.slot) || player.slot < 1 || player.slot > 10 || slots.has(player.slot)) throw new Error('Invalid player slot');
    slots.add(player.slot);
    if (typeof player.name !== 'string' || player.name.length > 80 || !Number.isInteger(player.team)) throw new Error('Invalid player identity');
    for (const value of [player.score, player.deadUnits, player.territoriesClaimed, player.collected, player.spent]) {
      if (!validNumber(value)) throw new Error('Invalid player statistics');
    }
    let resources = null;
    if (player.resources !== undefined) {
      if (!Array.isArray(player.resources) || player.resources.length !== resourceNames.length) throw new Error('Invalid resource detail');
      resources = player.resources.map((item, index) => {
        if (!item || item.name !== resourceNames[index] ||
            ![item.collected, item.spent, item.bought, item.sold].every((value) => validNumber(value)) ||
            (item.remaining !== undefined && item.remaining !== null && !validNumber(item.remaining))) {
          throw new Error('Invalid resource detail');
        }
        return { name: resourceNames[index], collected: item.collected, spent: item.spent,
          bought: item.bought, sold: item.sold, remaining: item.remaining ?? null };
      });
    }
    let statistics = null;
    if (player.statistics !== undefined) {
      if (!player.statistics || typeof player.statistics !== 'object' || Array.isArray(player.statistics)) throw new Error('Invalid extended statistics');
      statistics = {};
      for (const key of statisticKeys) {
        if (player.statistics[key] === undefined) continue;
        if (!validNumber(player.statistics[key]) &&
            !(player.statistics[key] === -1 && (key === 'lastTradeTime' || key === 'fealtySwornAt'))) {
          throw new Error('Invalid extended statistics');
        }
        statistics[key] = player.statistics[key];
      }
    }
    let unitTypes = null;
    if (player.unitTypes !== undefined) {
      if (!Array.isArray(player.unitTypes) || player.unitTypes.length > 128) throw new Error('Invalid unit type statistics');
      unitTypes = player.unitTypes.map((item) => {
        if (!item || typeof item.type !== 'string' || item.type.length < 1 || item.type.length > 80 ||
            ![item.produced, item.lost, item.killedCost, item.lostCost].every((value) => validNumber(value)) ||
            (item.killed !== undefined && !validNumber(item.killed)) ||
            (item.converted !== undefined && !validNumber(item.converted))) {
          throw new Error('Invalid unit type statistics');
        }
        return { type: item.type, produced: item.produced, lost: item.lost,
          killed: validNumber(item.killed) ? item.killed : null,
          converted: validNumber(item.converted) ? item.converted : null,
          killedCost: item.killedCost, lostCost: item.lostCost };
      });
    }
    let historyCounts = null;
    if (player.historyCounts !== undefined) {
      if (!Array.isArray(player.historyCounts) || player.historyCounts.length < 2 || player.historyCounts.length > 96) {
        throw new Error('Invalid native count history');
      }
      let previousTime = -1;
      historyCounts = player.historyCounts.map((row) => {
        if (!Array.isArray(row) || row.length !== 6 || !row.every((value) => validNumber(value)) ||
            row[0] < previousTime || row[0] > packet.gameSeconds + 10 ||
            !row.slice(1).every((value) => Number.isInteger(value) && value <= 100000) ||
            row[3] !== row[1] + row[2]) throw new Error('Invalid native count history');
        previousTime = row[0];
        return row;
      });
    }
    return { slot: player.slot, name: player.name, team: player.team, isObserver: player.isObserver === true,
      civilizationRaw: Number.isInteger(player.civilizationRaw) ? player.civilizationRaw : null,
      score: player.score, deadUnits: player.deadUnits, territoriesClaimed: player.territoriesClaimed,
      collected: player.collected, spent: player.spent, defeated: player.defeated === true,
      resources, statistics, unitTypes, historyCounts };
  });
  if (!players.some((player) => !player.isObserver)) throw new Error('No competitors');
  const units = [];
  if (packet.units !== undefined) {
    if (!Array.isArray(packet.units) || packet.units.length > 120) throw new Error('Invalid units');
    const ids = new Set();
    for (const unit of packet.units) {
      if (!Number.isSafeInteger(unit.id) || unit.id < 0 || ids.has(unit.id) || !slots.has(unit.ownerSlot) ||
          !validNumber(unit.x, -10000) || !validNumber(unit.y, -10000) || Math.abs(unit.x) > 10000 || Math.abs(unit.y) > 10000 ||
          typeof unit.type !== 'string' || unit.type.length > 80) throw new Error('Invalid unit');
      ids.add(unit.id);
      if (unit.health !== null && unit.health !== undefined && (!validNumber(unit.health) || unit.health > 1)) throw new Error('Invalid unit health');
      units.push({ id: unit.id, ownerSlot: unit.ownerSlot, type: unit.type, x: unit.x, y: unit.y,
        health: unit.health ?? null });
    }
  }
  return { schemaVersion: 1, matchId: packet.matchId, sequence: packet.sequence, gameSeconds: packet.gameSeconds,
    phase: packet.phase, executableHash: packet.executableHash, players, units,
    mapWidth: packet.mapWidth ?? null, mapHeight: packet.mapHeight ?? null,
    unitCoverage: units.length ? 'partial' : 'none' };
}



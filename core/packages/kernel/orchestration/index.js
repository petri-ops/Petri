'use strict';

const swarm = require('./swarm.js');

module.exports = {
  ...require('./task-api.js'),
  ...require('./planner.js'),
  SWARM_MODE: swarm.SWARM_MODE,
  SWARM_HARD_LIMITS: swarm.SWARM_HARD_LIMITS,
};

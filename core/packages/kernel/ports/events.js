'use strict';

const { portError } = require('./errors');
const { redactSensitiveValue } = require('../lib/redaction');

const EVENT_SINK_PORT_NAME = 'EventSink';
const EVENT_SINK_PORT_VERSION = 1;

function assertEventSink(sink) {
  if (!sink || typeof sink !== 'object' || typeof sink.emit !== 'function') {
    throw portError('invalid_port', 'EventSink.emit must be a function', { port: EVENT_SINK_PORT_NAME });
  }
  return true;
}

function createEventBus(sink) {
  assertEventSink(sink);
  return {
    emit(event) {
      const base = event && typeof event === 'object' ? event : {};
      return sink.emit({
        ...base,
        payload: redactSensitiveValue(base.payload === undefined ? {} : base.payload),
      });
    },
  };
}

module.exports = { EVENT_SINK_PORT_NAME, EVENT_SINK_PORT_VERSION, assertEventSink, createEventBus };

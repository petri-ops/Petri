/**
 * 共享 Host SDK 契约断言（H5）：Petri 纯宿主与第二宿主 Web smoke 共用。
 * 只断言协议 v1/host 公共契约，不绑定任何具体宿主实现。
 */
import assert from 'node:assert/strict';

export function assertHostProtocolContract(handshake) {
  assert.ok(handshake && typeof handshake === 'object', 'handshake required');
  assert.equal(handshake.protocolVersion, 1);
  assert.equal(handshake.kernelContractVersion, 1);
  assert.ok(Array.isArray(handshake.features));
  assert.ok(handshake.features.includes('task_events'), 'features must include task_events');
  assert.ok(handshake.features.includes('tool_call_callbacks'), 'features must include tool_call_callbacks');
  assert.ok(Array.isArray(handshake.ports));
}

export function assertHostTaskStreamContract(result, options = {}) {
  assert.ok(result && typeof result === 'object', 'task result required');
  assert.equal(result.status, 'completed');
  if (options.output !== undefined) assert.equal(result.output, options.output);
  assert.ok(Array.isArray(result.events) && result.events.length > 0, 'events must be non-empty');
  assert.ok(Number.isInteger(result.lastSeq));
  assert.equal(result.lastSeq, result.events.at(-1).seq, 'lastSeq must match final event seq');
  assert.ok(result.events.every((event, index) => event.protocolVersion === 1 && (index === 0 || event.seq === result.events.at(index - 1).seq + 1)));
}

export function assertHostAuditContract(chain, records) {
  assert.equal(chain && chain.ok, true, 'audit chain must verify');
  assert.ok(Array.isArray(records) && records.length > 0);
}

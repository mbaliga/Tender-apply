// A bid as a process. The Loop engine runs the steps, people answer the ones that are theirs, and every step's outcome
// is kept with the tender. The process is a LoopDefinition, so it opens in any BPMN tool.
//
// A bid lasts for weeks and the app closes many times in between, so nothing waits in memory. Each time something
// happens, the engine walks the process from the start: steps already done give back what was kept, and the walk stops
// at the first step that needs a person. That makes the records the only truth, and a walk always gives the same answer.
import { LoopRunDriver, validateDefinition, toBpmn } from '../shared-libraries/web/loop-engine/index.js';

const STEPS = [
  { id: 'read', name: 'Read', does: 'Reads the notice and the tender document, and lists what they ask for.', category: 'DETERMINISTIC_TRANSFORMATION' },
  { id: 'ai', name: 'Ask AI', does: 'Asks AI only for what the reading left open. Every answer has to quote the page.', category: 'MODEL_INFERENCE', only: 'ai' },
  { id: 'assess', name: 'Assess', does: 'Compares the tender with your rules, your company file and your past bids.', category: 'DETERMINISTIC_TRANSFORMATION' },
  { id: 'decide', name: 'Decide', does: 'You say whether to bid.', category: 'HUMAN_DECISION' },
  { id: 'prepare', name: 'Prepare', does: 'You gather papers and check the filled forms. The app keeps the list.', category: 'HUMAN_DECISION' },
  { id: 'check', name: 'Check', does: 'Looks for anything missing, unchecked or about to expire. If something is, the bid goes back to Prepare.', category: 'VERIFIER' },
  { id: 'approve', name: 'Approve', does: 'A second person looks before it leaves.', category: 'HUMAN_DECISION', only: 'approver' },
  { id: 'pack', name: 'Pack', does: 'Lists every file in the docket, so you know later exactly what went in.', category: 'ARTIFACT_IMPORT_EXPORT' },
  { id: 'submit', name: 'Hand over', does: 'You set the prices, sign, and submit on the portal. The app never does this.', category: 'HUMAN_DECISION' },
  { id: 'result', name: 'Result', does: 'You record who won.', category: 'HUMAN_DECISION' },
  { id: 'learn', name: 'Learn', does: 'Looks across your bids for a rule worth changing, and suggests it. You accept it or not.', category: 'DETERMINISTIC_TRANSFORMATION' },
];
export const stepsFor = (process) => STEPS.filter((s) => !s.only || process[s.only]);
export const stepOf = (id) => STEPS.find((s) => s.id === id);
const HUMAN = STEPS.filter((s) => s.category === 'HUMAN_DECISION').map((s) => s.id);

const node = (id, category, explanation, config, x) => ({
  nodeId: id, category, inputPorts: [], outputPorts: [], implementation: { kind: 'TYPED_SLOT', slotId: `tender.${id}` }, requestedCapabilities: [],
  authorityClass: 'PROPOSE', preferredExecutionTargets: [], permittedExecutionTargets: ['LOCAL_ANDROID'],
  timeoutPolicy: { timeoutSeconds: null, onTimeout: 'FAIL_SAFE' }, retryPolicy: { maxRetries: 0, backoff: 'NONE' }, idempotencyMode: 'PURE',
  compensation: { compensable: false, nonCompensabilityAcknowledged: true }, verificationRequirements: { requiredForSuccess: false, verifierIds: [] },
  sideEffectClass: 'NONE', onFailureTerminalState: 'FAILED_SAFE', explanation, config, presentation: { x, y: 160 },
});

/** The process as a LoopDefinition, with the steps that [process] switches on. */
export function definition(process) {
  const on = stepsFor(process), has = (id) => on.some((s) => s.id === id);
  const nodes = [node('start', 'DETERMINISTIC_TRANSFORMATION', 'A tender comes in.', { passthrough: true, name: 'Start' }, 0),
    ...on.map((s, i) => node(s.id, s.category, s.does, { name: s.name }, 180 * (i + 1))),
    node('end', 'DETERMINISTIC_TRANSFORMATION', 'The bid is closed.', { passthrough: true, name: 'End' }, 180 * (on.length + 1))];
  const edges = [], gateways = [];
  const go = (from, to, label = null, gatewayId = null) => edges.push({ edgeId: `${from}-${to}`, fromNodeId: from, toNodeId: to, label, gatewayId });
  /** One way out when [condition] holds, else the other. */
  const fork = (from, label, condition, to, otherLabel, other) => {
    const id = `${from}?`;
    gateways.push({
      gatewayId: id, exhaustive: true, outcomes: [{ label, conditionExpression: condition, priority: 1, targetNodeId: to }],
      defaultOrTerminalFailurePath: { label: otherLabel, targetNodeId: other },
    });
    go(from, to, label, id); go(from, other, otherLabel, id);
  };
  go('start', 'read');
  if (has('ai')) { fork('read', 'Something is still open', 'output.open > 0', 'ai', 'Nothing is open', 'assess'); go('ai', 'assess'); } else go('read', 'assess');
  go('assess', 'decide');
  fork('decide', 'Bid', "output.answer == 'bid'", 'prepare', 'Pass', 'learn');
  go('prepare', 'check');
  fork('check', 'Everything is there', 'output.passed == true', has('approve') ? 'approve' : 'pack', 'Something is missing', 'prepare');
  if (has('approve')) fork('approve', 'Approved', "output.answer == 'yes'", 'pack', 'Sent back', 'prepare');
  go('pack', 'submit');
  fork('submit', 'Submitted', "output.answer == 'yes'", 'result', 'Not submitted', 'learn');
  go('result', 'learn');
  go('learn', 'end');
  return {
    loopId: 'tender-bid', semanticVersion: '1.0.0', objective: 'Take one tender from found to won or lost.', documentationRef: null,
    inputSchema: { location: 'INLINE', inlineSchema: { type: 'object' } }, outputSchema: { location: 'INLINE', inlineSchema: { type: 'object' } },
    startNodeId: 'start', terminalNodeIds: ['end'], nodes, edges, gateways,
    // A person may go round Prepare and Check many times. The caps only stop a process that can't end.
    budgets: { steps: 2000, wallClockSeconds: 0, tokens: 200000, cost: { amountMinor: 100000, amount: 1000, currency: 'USD' }, toolCalls: 0 },
    bindingSlots: [], requiredCapabilities: [], executionTargetConstraints: { permittedTargetTypes: ['LOCAL_ANDROID'] }, distributionConstraints: {},
    minEngineVersion: '1.0.0', maxEngineVersion: null, verificationPolicy: { requireVerificationForSuccess: false, verifiers: [] },
    terminalStateMapping: { unverifiedSuccessAllowed: true, nodeFailureEscalations: [] },
    provenance: { sourceLocation: 'tender-apply', projectRevision: 'n/a', initiatingPrincipal: 'app' }, licenseRef: { spdxId: 'NOASSERTION' },
  };
}
export const bpmn = (process) => toBpmn(definition(process));
export const problems = (process) => validateDefinition(definition(process)).findings;

/**
 * Walks a bid. [kept] are the steps done so far, `[{ step, at, by, output }]`. [work] does the app's own steps:
 * `{ read, ai, assess, check, pack, learn }`, each an async function of the outputs so far, by step.
 * Gives `{ steps, waiting, done, problem }`: the kept steps with any new ones after them, and the person's step it now
 * waits at.
 */
export async function walk(process, kept, work, now) {
  const queue = new Map();
  for (const k of kept) queue.set(k.step, [...(queue.get(k.step) || []), k]);
  const steps = [];
  let waiting = null, handle = null;
  const run = (id) => async (_node, input, ctx) => {
    const old = queue.get(id)?.shift();
    // A step that was done before costs nothing to give back. A new AI step reports what it cost.
    const spent = (cents) => { if (id === 'ai') ctx.reportUsage({ cost: { amountMinor: Math.ceil(cents || 0), currency: 'USD' } }); };
    if (old) { spent(0); steps.push(old); return old.output; }
    if (HUMAN.includes(id)) {
      waiting = id;
      queueMicrotask(() => handle.cancel('waiting for a person'));
      return new Promise((_, no) => ctx.signal.addEventListener('abort', () => no(new Error('waiting for a person')), { once: true }));
    }
    const output = await work[id](Object.fromEntries(steps.map((s) => [s.step, s.output])));
    spent(output.cents);
    steps.push({ step: id, at: now(), by: id === 'ai' ? 'ai' : 'app', output });
    return output;
  };
  const driver = new LoopRunDriver({ executors: Object.fromEntries(STEPS.map((s) => [s.id, run(s.id)])) });
  handle = driver.start(definition(process), 'Take this tender from found to won or lost.', { hardCap: 2000 });
  const { run: result } = await handle.promise;
  const done = result.runState.startsWith('SUCCEEDED');
  return { steps, waiting, done, problem: done || waiting ? null : result.terminalReason?.detail || result.runState };
}

/** [steps] as they stood before the latest [step], and what that undoes. */
export function before(steps, step) {
  const at = steps.map((s) => s.step).lastIndexOf(step);
  return at < 0 ? null : { kept: steps.slice(0, at), undone: steps.slice(at) };
}

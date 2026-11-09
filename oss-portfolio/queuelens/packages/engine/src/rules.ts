import { levenshtein } from './resolve.js';
import { findCronOverlaps } from './simulator.js';
import { SEVERITY_RANK } from './types.js';
import type { Binding, Finding, ProducerCall, TopologyGraph, WorkerNode } from './types.js';

const DOC = (id: string) => `docs/index.md#${id.toLowerCase()}`;

function finding(
  id: string,
  severity: 'error' | 'warning' | 'info',
  title: string,
  detail: string,
  fix: string,
  file?: string,
  line?: number,
): Finding {
  return { id, severity, title, detail, fix, docsPath: DOC(id), ...(file ? { file } : {}), ...(line ? { line } : {}) };
}

function inboundEnqueues(target: string, producers: ProducerCall[]): ProducerCall[] {
  return producers.filter((p) => p.kind === 'enqueue' && p.target === target);
}

function exchangesFeeding(queue: string, bindings: Binding[]): string[] {
  return bindings.filter((b) => b.queue === queue).map((b) => b.exchange);
}

function exchangeReachableQueues(exchange: string, bindings: Binding[]): string[] {
  return bindings.filter((b) => b.exchange === exchange).map((b) => b.queue);
}

function queueHasConsumer(queue: string, workers: WorkerNode[]): boolean {
  return workers.some((w) => w.queueName === queue);
}

/**
 * The QueueLens rule pack (QL001–QL010). Pure over the topology graph.
 */
export function applyRules(graph: TopologyGraph): Finding[] {
  const findings: Finding[] = [];
  const { nodes, workers, producers, bindings } = graph;

  const queues = nodes.filter((n) => n.kind === 'queue');
  const exchanges = nodes.filter((n) => n.kind === 'exchange');

  // ── Consumers without producers (QL001) and producers without consumers (QL002/QL009) ──
  const producerTargets = new Set(producers.map((p) => p.target));
  const isTypoOfTarget = (name: string): boolean =>
    [...producerTargets].some((t) => t !== name && levenshtein(t, name) <= 2);

  for (const worker of workers) {
    const queue = queues.find((q) => q.name === worker.queueName);
    const hasInbound =
      inboundEnqueues(worker.queueName, producers).length > 0 ||
      exchangesFeeding(worker.queueName, bindings).some((ex) =>
        producers.some((p) => p.kind === 'publish' && p.target === ex),
      ) ||
      producers.some((p) => p.kind === 'publish' && p.target === worker.queueName);
    // Skip queues that are probable typo victims of an existing producer — QL009 explains them.
    if (!hasInbound && !isTypoOfTarget(worker.queueName) && (!queue || !queue.unresolved)) {
      findings.push(
        finding(
          'QL001',
          'warning',
          `Orphan consumer: no producer publishes to "${worker.queueName}"`,
          `A worker consumes "${worker.queueName}" but nothing in this repo enqueues to it. Either the producer lives elsewhere (document it) or this flow is dead.`,
          'Delete the worker, or add/restore the producer; dead consumers mask missing jobs.',
          worker.file,
          worker.line,
        ),
      );
    }
  }

  for (const producer of producers) {
    if (producer.kind === 'enqueue') {
      const consumers = workers.filter((w) => w.queueName === producer.target);
      if (consumers.length === 0) {
        // Typo detection: near-match against consumer-attached queue names
        const consumerQueues = [...new Set(workers.map((w) => w.queueName))];
        const typo = consumerQueues.find(
          (q) => q !== producer.target && levenshtein(q, producer.target) <= 2,
        );
        if (typo) {
          findings.push(
            finding(
              'QL009',
              'warning',
              `Probable queue-name typo: "${producer.target}" (did you mean "${typo}"?)`,
              `A job is enqueued to "${producer.target}" but the nearest consumer-attached queue is "${typo}" (Levenshtein ≤ 2). These jobs will sit in a queue nobody drains.`,
              `Fix the name at ${producer.file}:${producer.line} to "${typo}" (or register the intended queue).`,
              producer.file,
              producer.line,
            ),
          );
        } else {
          findings.push(
            finding(
              'QL002',
              'error',
              `Black hole: "${producer.target}" has no consumer`,
              `Jobs are enqueued to "${producer.target}" but no worker consumes it. Every job sent there is dead on arrival (or the worker is missing).`,
              'Add the missing worker, or remove the producer — never leave silent queues.',
              producer.file,
              producer.line,
            ),
          );
        }
      }
    } else {
      // publish → exchange/queue
      const exchange = exchanges.find((e) => e.name === producer.target);
      const directQueue = queues.find((q) => q.name === producer.target && q.source === 'rabbitmq');
      const boundQueues = exchangeReachableQueues(producer.target, bindings);
      const consumed = boundQueues.some((q) => queueHasConsumer(q, workers));
      const directConsume = directQueue ? queueHasConsumer(producer.target, workers) : false;
      if (exchange && boundQueues.length === 0) {
        findings.push(
          finding(
            'QL002',
            'error',
            `Black hole: exchange "${producer.target}" has no bound queue`,
            `A message is published to exchange "${producer.target}" but nothing is bound to it — messages vanish. (It may also never be asserted.)`,
            'Bind a queue to the exchange or remove the publish.',
            producer.file,
            producer.line,
          ),
        );
      } else if (exchange && boundQueues.length > 0 && !consumed) {
        findings.push(
          finding(
            'QL002',
            'error',
            `Black hole: queue(s) bound to "${producer.target}" have no consumer`,
            `Messages published to "${producer.target}" reach ${boundQueues.join(', ')}, but no worker consumes them.`,
            'Add the missing consumer(s) or drop the flow.',
            producer.file,
            producer.line,
          ),
        );
      } else if (!exchange && !directQueue && !directConsume) {
        findings.push(
          finding(
            'QL002',
            'error',
            `Black hole: "${producer.target}" is never asserted or consumed`,
            `A message is published to "${producer.target}" but it is neither an asserted exchange/queue nor consumed anywhere.`,
            'Assert the exchange/queue and bind/consume it, or remove the publish.',
            producer.file,
            producer.line,
          ),
        );
      }
    }
  }

  // ── BullMQ worker hygiene (QL003/QL004) ──
  for (const worker of workers) {
    if (worker.source !== 'bullmq') continue;
    if (!worker.handlers.includes('failed')) {
      findings.push(
        finding(
          'QL003',
          'error',
          `Worker for "${worker.queueName}" has no 'failed' handler`,
          'BullMQ emits `failed` on every job failure. Without a listener you have no DLQ/alerting path — poison jobs vanish silently.',
          "Add worker.on('failed', async (job, err) => { /* DLQ or alert */ })",
          worker.file,
          worker.line,
        ),
      );
    }
    if (!worker.handlers.includes('error')) {
      findings.push(
        finding(
          'QL004',
          'error',
          `Worker for "${worker.queueName}" has no 'error' handler`,
          "Per BullMQ docs, an worker without an `error` listener can crash the Node process on worker errors. This is a production outage waiting to happen.",
          "Add worker.on('error', (err) => { /* log + metrics */ })",
          worker.file,
          worker.line,
        ),
      );
    }
  }

  // ── Retry hygiene (QL005) and retention (QL006) ──
  for (const producer of producers) {
    if (producer.kind === 'enqueue' && typeof producer.attempts === 'number' && producer.attempts >= 3 && !producer.hasBackoff) {
      findings.push(
        finding(
          'QL005',
          'warning',
          `Unbounded retries: ${producer.attempts} attempts with no backoff ("${producer.target}")`,
          `Retrying ${producer.attempts}× with immediate re-fire hammers the downstream service exactly when it is already struggling.`,
          'Add a backoff strategy: { attempts: N, backoff: { type: "exponential", delay: 1000 } }.',
          producer.file,
          producer.line,
        ),
      );
    }
  }
  for (const worker of workers) {
    if (worker.source !== 'bullmq') continue;
    const producerHasRemoveOnFail = producers.some(
      (p) => p.kind === 'enqueue' && p.target === worker.queueName && p.hasRemoveOnFail,
    );
    if (!worker.opts.removeOnFail && !producerHasRemoveOnFail) {
      findings.push(
        finding(
          'QL006',
          'info',
          `Failed jobs for "${worker.queueName}" are retained forever`,
          'No removeOnFail config anywhere for this queue — the failed set grows unbounded and old failures obscure new ones.',
          'Set removeOnFail: { count: 1000 } (or an age) on the worker or producers.',
          worker.file,
          worker.line,
        ),
      );
    }
  }

  // ── Repeatable hygiene (QL007) and pileups (QL008) ──
  const repeatables = producers.filter((p) => p.repeatPattern);
  for (const p of repeatables) {
    if (!p.hasJobId) {
      findings.push(
        finding(
          'QL007',
          'warning',
          `Repeatable job without explicit jobId ("${p.target}", pattern "${p.repeatPattern}")`,
          'Without a deterministic jobId, re-adding the repeatable (e.g. after redeploy) can stack duplicate schedules — the job fires twice per tick.',
          'Add jobId: "daily-report" so BullMQ deduplicates the repeatable.',
          p.file,
          p.line,
        ),
      );
    }
  }
  if (repeatables.length >= 2) {
    const overlaps = findCronOverlaps(repeatables.map((p) => p.repeatPattern!));
    for (const overlap of overlaps) {
      findings.push(
        finding(
          'QL008',
          'warning',
          `Cron pileup: "${overlap.patternA}" and "${overlap.patternB}" fire together`,
          `The two repeatable patterns overlap ${overlap.overlapCount} time(s) in a 7-day window (first: ${overlap.firstOverlap}). Simultaneous runs can double-process or DDoS your own database.`,
          'Merge the schedules, stagger the minutes, or add an overlap guard (lock/unique job key).',
          repeatables[0]!.file,
          repeatables[0]!.line,
        ),
      );
    }
  }

  // ── RabbitMQ prefetch hygiene (QL010) ──
  const rabbitWorkers = workers.filter((w) => w.source === 'rabbitmq');
  const anyPrefetch = graph.prefetchScopes.length > 0;
  if (rabbitWorkers.length > 0 && !anyPrefetch) {
    findings.push(
      finding(
        'QL010',
        'info',
        'RabbitMQ consumers without prefetch configuration',
        'consume() was found but no channel.prefetch(n) anywhere — unbounded delivery can overwhelm the handler and balloon memory under load.',
        'Call channel.prefetch(n) before consume() to bound in-flight deliveries.',
        rabbitWorkers[0]!.file,
        rabbitWorkers[0]!.line,
      ),
    );
  }

  findings.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.id.localeCompare(b.id));
  return findings;
}

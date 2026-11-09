import { join } from 'node:path';
import { Node, Project, SourceFile, SyntaxKind } from 'ts-morph';
import { hasProp, objectProp, resolveName, resolveObjectLiteral } from '../resolve.js';
import type {
  Binding,
  GraphNode,
  ProducerCall,
  SourceKind,
  TopologyGraph,
  WorkerNode,
} from '../types.js';

const IGNORED = ['node_modules', '/dist/', '/.next/', '/build/', '/coverage/', '/.git/'];

interface ScanState {
  nodes: GraphNode[];
  workers: WorkerNode[];
  producers: ProducerCall[];
  bindings: Binding[];
  prefetchScopes: Set<string>;
  workerVars: Map<string, WorkerNode>;
  queueVars: Map<string, GraphNode>;
  channelVars: Map<string, SourceKind>;
}

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

function addNode(
  state: ScanState,
  kind: 'queue' | 'exchange',
  name: string,
  source: SourceKind,
  file: string,
  line: number,
  unresolved = false,
): GraphNode {
  const existing = state.nodes.find((n) => n.kind === kind && n.name === name && n.source === source);
  if (existing) return existing;
  const node: GraphNode = { id: nextId(kind), kind, name, source, file, line, unresolved: unresolved || undefined };
  state.nodes.push(node);
  return node;
}

export function scanTopology(rootDir: string, files?: SourceFile[]): TopologyGraph {
  idCounter = 0;
  const state: ScanState = {
    nodes: [],
    workers: [],
    producers: [],
    bindings: [],
    prefetchScopes: new Set(),
    workerVars: new Map(),
    queueVars: new Map(),
    channelVars: new Map(),
  };

  const project = files
    ? undefined
    : new Project({ skipAddingFilesFromTsConfig: true });
  const sourceFiles = files ?? project!.addSourceFilesAtPaths([
    join(rootDir, '**/*.{ts,js,mts,cts,mjs,cjs}'),
    `!${join(rootDir, '**/node_modules/**')}`,
    `!${join(rootDir, '**/dist/**')}`,
    `!${join(rootDir, '**/.next/**')}`,
    `!${join(rootDir, '**/build/**')}`,
    `!${join(rootDir, '**/coverage/**')}`,
  ]);

  for (const sf of sourceFiles) {
    const filePath = sf.getFilePath();
    if (!files && IGNORED.some((seg) => filePath.includes(seg))) continue;
    const rel = relPath(rootDir, filePath);
    scanBullMq(sf, rel, state);
    scanRabbitMq(sf, rel, state);
  }

  return {
    nodes: state.nodes,
    workers: state.workers,
    producers: state.producers,
    bindings: state.bindings,
    prefetchScopes: [...state.prefetchScopes],
  };
}

function relPath(rootDir: string, filePath: string): string {
  const norm = filePath.replace(/\\/g, '/');
  const root = rootDir.replace(/\\/g, '/').replace(/\/+$/, '');
  return norm.startsWith(root + '/') ? norm.slice(root.length + 1) : norm;
}

function lineOf(sf: SourceFile, pos: number): number {
  return sf.getLineAndColumnAtPos(pos).line;
}

function scanBullMq(sf: SourceFile, rel: string, state: ScanState): void {
  // new Queue(name, opts?)
  for (const New of sf.getDescendantsOfKind(SyntaxKind.NewExpression)) {
    const callee = New.getExpression().getText();
    const firstArg = New.getArguments()[0];
    if (callee === 'Queue') {
      const name = resolveName(firstArg, sf);
      const node = addNode(state, 'queue', name ?? '<unresolved>', 'bullmq', rel, lineOf(sf, New.getStart()), name === undefined);
      if (Node.isIdentifier(firstArg)) state.queueVars.set(firstArg.getText(), node);
      // Also register the assigned variable if `const q = new Queue(...)`
      const parent = New.getParent();
      if (parent && Node.isVariableDeclaration(parent)) {
        state.queueVars.set(parent.getName(), node);
      }
    } else if (callee === 'Worker') {
      const name = resolveName(firstArg, sf);
      const optsNode = resolveObjectLiteral(New.getArguments()[2], sf);
      const concurrencyInit = objectProp(optsNode, 'concurrency');
      const worker: WorkerNode = {
        id: nextId('worker'),
        queueName: name ?? '<unresolved>',
        source: 'bullmq',
        file: rel,
        line: lineOf(sf, New.getStart()),
        handlers: [],
        opts: {
          ...(concurrencyInit && Node.isNumericLiteral(concurrencyInit)
            ? { concurrency: concurrencyInit.getLiteralValue() }
            : {}),
          ...(hasProp(optsNode, 'removeOnFail') ? { removeOnFail: true } : {}),
        },
      };
      state.workers.push(worker);
      const parent = New.getParent();
      if (parent && Node.isVariableDeclaration(parent)) {
        state.workerVars.set(parent.getName(), worker);
      }
    }
  }

  // queue.add(...) / queue.addBulk([...]) and worker.on(...)
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const expr = call.getExpression();
    if (!Node.isPropertyAccessExpression(expr)) continue;
    const method = expr.getName();
    const base = expr.getExpression();
    if (!Node.isIdentifier(base)) continue;
    const baseName = base.getText();

    if (method === 'add' && state.queueVars.has(baseName)) {
      const queueNode = state.queueVars.get(baseName)!;
      const args = call.getArguments();
      const jobNameArg = args[0];
      const optsNode = resolveObjectLiteral(args[2], sf);
      const repeatNode = objectProp(optsNode, 'repeat');
      const patternNode = objectProp(repeatNode, 'pattern');
      const attemptsNode = objectProp(optsNode, 'attempts');
      state.producers.push({
        id: nextId('producer'),
        kind: 'enqueue',
        target: queueNode.name,
        jobName: jobNameArg && Node.isStringLiteral(jobNameArg) ? jobNameArg.getLiteralText() : undefined,
        repeatPattern:
          patternNode && Node.isStringLiteral(patternNode) ? patternNode.getLiteralText() : undefined,
        hasJobId: hasProp(optsNode, 'jobId'),
        ...(attemptsNode && Node.isNumericLiteral(attemptsNode)
          ? { attempts: attemptsNode.getLiteralValue() }
          : {}),
        hasBackoff: hasProp(optsNode, 'backoff'),
        hasRemoveOnFail: hasProp(optsNode, 'removeOnFail'),
        file: rel,
        line: lineOf(sf, call.getStart()),
        source: 'bullmq',
      });
    } else if (method === 'addBulk' && state.queueVars.has(baseName)) {
      const queueNode = state.queueVars.get(baseName)!;
      const arg = call.getArguments()[0];
      if (arg && Node.isArrayLiteralExpression(arg)) {
        for (const element of arg.getElements()) {
          if (!Node.isObjectLiteralExpression(element)) continue;
          const nameProp = element.getProperty('name');
          const optsNode = element.getProperty('opts');
          const repeatNode = objectProp(optsNode, 'repeat');
          const patternNode = objectProp(repeatNode, 'pattern');
          const attemptsNode = objectProp(optsNode, 'attempts');
          const nameInit = nameProp && Node.isPropertyAssignment(nameProp) ? nameProp.getInitializer() : undefined;
          const attemptsInit =
            attemptsNode && Node.isPropertyAssignment(attemptsNode) ? attemptsNode.getInitializer() : undefined;
          state.producers.push({
            id: nextId('producer'),
            kind: 'enqueue',
            target: queueNode.name,
            jobName: nameInit && Node.isStringLiteral(nameInit) ? nameInit.getLiteralText() : undefined,
            repeatPattern:
              patternNode && Node.isStringLiteral(patternNode) ? patternNode.getLiteralText() : undefined,
            hasJobId: hasProp(optsNode, 'jobId'),
            ...(attemptsInit && Node.isNumericLiteral(attemptsInit)
              ? { attempts: attemptsInit.getLiteralValue() }
              : {}),
            hasBackoff: hasProp(optsNode, 'backoff'),
            hasRemoveOnFail: hasProp(optsNode, 'removeOnFail'),
            file: rel,
            line: lineOf(sf, call.getStart()),
            source: 'bullmq',
          });
        }
      }
    } else if (method === 'on' && state.workerVars.has(baseName)) {
      const worker = state.workerVars.get(baseName)!;
      const first = call.getArguments()[0];
      if (first && Node.isStringLiteral(first)) {
        const ev = first.getLiteralText();
        if (['failed', 'error', 'completed', 'stalled'].includes(ev)) {
          worker.handlers.push(ev);
        }
      }
    }
  }
}

function scanRabbitMq(sf: SourceFile, rel: string, state: ScanState): void {
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const expr = call.getExpression();
    if (!Node.isPropertyAccessExpression(expr)) continue;
    const method = expr.getName();
    const base = expr.getExpression();
    if (!Node.isIdentifier(base)) continue;
    const args = call.getArguments();

    const withName = (fn: (name: string) => void) => {
      const name = resolveName(args[0], sf);
      if (name) fn(name);
    };

    if (method === 'assertQueue') {
      withName((name) => {
        const node = addNode(state, 'queue', name, 'rabbitmq', rel, lineOf(sf, call.getStart()));
        state.channelVars.set(base.getText(), 'rabbitmq');
        state.queueVars.set(name, node);
      });
    } else if (method === 'assertExchange') {
      withName((name) => {
        addNode(state, 'exchange', name, 'rabbitmq', rel, lineOf(sf, call.getStart()));
        state.channelVars.set(base.getText(), 'rabbitmq');
      });
    } else if (method === 'bindQueue') {
      const q = resolveName(args[0], sf);
      const ex = resolveName(args[1], sf);
      const pattern = resolveName(args[2], sf);
      if (q && ex) {
        state.bindings.push({ queue: q, exchange: ex, pattern, file: rel, line: lineOf(sf, call.getStart()) });
        state.channelVars.set(base.getText(), 'rabbitmq');
      }
    } else if (method === 'publish') {
      const target = resolveName(args[0], sf);
      if (target) {
        state.producers.push({
          id: nextId('producer'),
          kind: 'publish',
          target,
          hasJobId: false,
          hasBackoff: false,
          hasRemoveOnFail: false,
          file: rel,
          line: lineOf(sf, call.getStart()),
          source: 'rabbitmq',
        });
        state.channelVars.set(base.getText(), 'rabbitmq');
      }
    } else if (method === 'consume') {
      const q = resolveName(args[0], sf);
      if (q) {
        state.workers.push({
          id: nextId('worker'),
          queueName: q,
          source: 'rabbitmq',
          file: rel,
          line: lineOf(sf, call.getStart()),
          handlers: ['consume'],
          opts: {},
        });
        state.channelVars.set(base.getText(), 'rabbitmq');
      }
    } else if (method === 'prefetch') {
      state.prefetchScopes.add(rel);
      state.channelVars.set(base.getText(), 'rabbitmq');
    }
  }
}

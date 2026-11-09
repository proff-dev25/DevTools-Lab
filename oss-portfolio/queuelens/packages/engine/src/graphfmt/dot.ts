import type { TopologyGraph } from '../types.js';

function sanitize(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/** Export the topology as a valid Graphviz DOT digraph. */
export function graphToDot(graph: TopologyGraph): string {
  const lines: string[] = [];
  lines.push('digraph queuelens {');
  lines.push('  rankdir=LR;');
  lines.push('  node [shape=box style="rounded,filled" fontname="Helvetica"];');

  for (const node of graph.nodes) {
    const color = node.kind === 'exchange' ? '#f5f5f4' : '#d9f99d';
    lines.push(
      `  "${sanitize(node.id)}" [label="${node.kind}: ${node.name}" fillcolor="${color}"];`,
    );
  }
  for (const worker of graph.workers) {
    const color = worker.source === 'bullmq' ? '#fda4af' : '#a5b4fc';
    lines.push(
      `  "${sanitize(worker.id)}" [label="worker: ${worker.queueName}" fillcolor="${color}"];`,
    );
  }

  for (const producer of graph.producers) {
    if (producer.kind === 'enqueue') {
      const queue = graph.nodes.find((n) => n.kind === 'queue' && n.name === producer.target);
      if (queue) {
        const style = producer.repeatPattern ? ' [style=dashed]' : '';
        lines.push(`  "p_${sanitize(producer.target)}_to_${sanitize(queue.id)}" ${style}`);
      }
    }
  }
  // Simpler, robust edge model: producers target name; bindings exchange→queue; workers consume queue.
  for (const producer of graph.producers) {
    const targetNode = graph.nodes.find((n) => n.name === producer.target);
    if (targetNode) {
      lines.push(
        `  "${sanitize('p_' + producer.id)}" -> "${sanitize(targetNode.id)}";`,
      );
    }
  }
  for (const b of graph.bindings) {
    const ex = graph.nodes.find((n) => n.kind === 'exchange' && n.name === b.exchange);
    const q = graph.nodes.find((n) => n.kind === 'queue' && n.name === b.queue);
    if (ex && q) lines.push(`  "${sanitize(ex.id)}" -> "${sanitize(q.id)}";`);
  }
  for (const w of graph.workers) {
    const q = graph.nodes.find((n) => n.kind === 'queue' && n.name === w.queueName);
    if (q) lines.push(`  "${sanitize(q.id)}" -> "${sanitize(w.id)}";`);
  }

  lines.push('}');
  return lines.join('\n');
}

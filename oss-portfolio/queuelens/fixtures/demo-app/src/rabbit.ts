import amqp from 'amqplib';

/**
 * RabbitMQ flow. Healthy: orders-exchange → orders-audit (bound + consumed).
 * Planted bugs: publish to never-asserted payments-exchange → QL002;
 * orphan consume on audit-trail → QL001; no channel.prefetch anywhere → QL010.
 */
export async function setupRabbit(): Promise<void> {
  const conn = await amqp.connect('amqp://localhost');
  const ch = await conn.createChannel();

  await ch.assertExchange('orders-exchange', 'topic');
  await ch.assertQueue('orders-audit');
  await ch.bindQueue('orders-audit', 'orders-exchange', 'order.created');
  await ch.consume('orders-audit', (msg) => {
    if (msg) ch.ack(msg);
  });

  await ch.publish('orders-exchange', 'order.created', Buffer.from('{}'));

  await ch.publish('payments-exchange', 'payment.settled', Buffer.from('{}'));

  await ch.consume('audit-trail', (msg) => {
    if (msg) ch.ack(msg);
  });
}

import { Hono } from 'hono';
import {
  getPaperBotDashboardData,
  manualClosePaperPosition,
  runPaperBotEntryScan,
  runPaperBotMonitor,
  updatePaperBotSettings,
} from '../jobs/paperBot.js';

export const paperBotRoutes = new Hono();

paperBotRoutes.get('/', async (c) => {
  try {
    const data = await getPaperBotDashboardData();
    return c.json(data);
  } catch (err) {
    return c.json({ error: err.message }, 500);
  }
});

paperBotRoutes.post('/settings', async (c) => {
  try {
    const body = await c.req.json();
    const res = updatePaperBotSettings(body);
    return c.json({ success: true, ...res });
  } catch (err) {
    return c.json({ error: err.message }, 500);
  }
});

paperBotRoutes.post('/scan-now', async (c) => {
  try {
    const [mon, scan] = await Promise.all([
      runPaperBotMonitor({ force: true }),
      runPaperBotEntryScan({ force: true }),
    ]);
    const dashboard = await getPaperBotDashboardData();
    return c.json({ success: true, monitor: mon, scan, dashboard });
  } catch (err) {
    return c.json({ error: err.message }, 500);
  }
});

paperBotRoutes.post('/close/:symbol', async (c) => {
  try {
    const symbol = c.req.param('symbol');
    const res = await manualClosePaperPosition(symbol);
    if (!res.success) return c.json(res, 404);
    const dashboard = await getPaperBotDashboardData();
    return c.json({ ...res, dashboard });
  } catch (err) {
    return c.json({ error: err.message }, 500);
  }
});

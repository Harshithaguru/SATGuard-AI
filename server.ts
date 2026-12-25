import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { TelemetryEngine } from './server/telemetryEngine.ts';
import { generateFaultDiagnostic } from './server/aiDiagnostics.ts';
import type { SseTelemetryEvent } from './src/types/orbital.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_DIRECTOR_EMAIL = (process.env.DEFAULT_DIRECTOR_EMAIL ?? '').trim().toLowerCase();
const app = express();
app.use(express.json({ limit: '512kb' }));

const engine = new TelemetryEngine();
const sseClients = new Set<Response>();

function broadcast(event: SseTelemetryEvent) {
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

setInterval(() => {
  if (sseClients.size === 0) return;
  const { ticks, satellite_summary, autoLog } = engine.step();
  broadcast({
    type: 'tick',
    server_time: new Date().toISOString(),
    connected_clients: sseClients.size,
    ticks,
    satellite_summary,
    log: autoLog,
  });
}, 1500);

const injectFaultSchema = z.object({
  satelliteId: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  faultType: z.enum([
    'THERMAL_RUNAWAY',
    'BATTERY_DRAIN',
    'REACTION_WHEEL_VIBRATION',
    'COMMS_BLACKOUT',
  ]),
  triggeredBy: z.string().min(1).max(120).optional(),
  role: z.enum(['flight_director', 'telemetry_analyst']).optional(),
});

const recoverSchema = z.object({
  satelliteId: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  executedBy: z.string().min(1).max(120).optional(),
  role: z.enum(['flight_director', 'telemetry_analyst']).optional(),
});

const diagnoseSchema = z.object({
  satelliteId: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  telemetryWindow: z.array(z.any()).max(80).optional(),
  logs: z.array(z.any()).max(40).optional(),
});

app.get('/api/health', (_req: Request, res: Response) => {
  const hasGeminiKey = Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  res.json({
    ok: true,
    service: 'satguard-api',
    telemetry_mode: 'SIMULATED',
    director_email_configured: Boolean(DEFAULT_DIRECTOR_EMAIL),
    connected_clients: sseClients.size,
    ai_mode: hasGeminiKey ? 'gemini-helium' : 'fallback_playbook',
    server_time: new Date().toISOString(),
  });
});

app.get('/api/satellites', (_req: Request, res: Response) => {
  res.json({
    telemetry_mode: 'SIMULATED',
    satellites: engine.getAllSatellites(),
    logs: engine.getLogs(100),
    server_time: new Date().toISOString(),
    connected_clients: sseClients.size,
  });
});

app.get('/api/stream/telemetry', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  sseClients.add(res);

  const initEvent: SseTelemetryEvent = {
    type: 'init',
    server_time: new Date().toISOString(),
    connected_clients: sseClients.size,
    satellites: engine.getAllSatellites(),
    logs: engine.getLogs(100),
  };
  res.write(`data: ${JSON.stringify(initEvent)}\n\n`);

  broadcast({
    type: 'presence',
    server_time: new Date().toISOString(),
    connected_clients: sseClients.size,
  });

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
    broadcast({
      type: 'presence',
      server_time: new Date().toISOString(),
      connected_clients: sseClients.size,
    });
  });
});

app.post('/api/faults/inject', (req: Request, res: Response) => {
  const parsed = injectFaultSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid fault injection payload', details: parsed.error.flatten() });
    return;
  }

  try {
    const { satelliteId, faultType, triggeredBy } = parsed.data;
    const result = engine.injectFault(satelliteId, faultType, triggeredBy || 'Mission Operator');

    broadcast({
      type: 'fault',
      server_time: new Date().toISOString(),
      connected_clients: sseClients.size,
      satellites: engine.getAllSatellites(),
      log: result.log,
      fault_info: {
        satellite_id: satelliteId,
        fault_type: faultType,
        triggered_by: triggeredBy || 'Mission Operator',
      },
    });

    res.json(result);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Fault injection failed' });
  }
});

app.post('/api/faults/recover', (req: Request, res: Response) => {
  const parsed = recoverSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid recovery payload', details: parsed.error.flatten() });
    return;
  }

  if (parsed.data.role && parsed.data.role !== 'flight_director') {
    res.status(403).json({
      error: 'Recovery approval and execution require Flight Director clearance.',
    });
    return;
  }

  try {
    const { satelliteId, executedBy } = parsed.data;
    const result = engine.recoverSatellite(satelliteId, executedBy || 'Flight Director');

    broadcast({
      type: 'recovery',
      server_time: new Date().toISOString(),
      connected_clients: sseClients.size,
      satellites: engine.getAllSatellites(),
      log: result.log,
    });

    res.json(result);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Recovery command failed' });
  }
});

app.post('/api/demo/reset', (req: Request, res: Response) => {
  const role = req.body?.role;
  if (role && role !== 'flight_director') {
    res.status(403).json({ error: 'Fleet reset requires Flight Director clearance.' });
    return;
  }
  engine.resetFleet();
  broadcast({
    type: 'reset',
    server_time: new Date().toISOString(),
    connected_clients: sseClients.size,
    satellites: engine.getAllSatellites(),
    logs: engine.getLogs(100),
  });
  res.json({ ok: true, satellites: engine.getAllSatellites(), logs: engine.getLogs(100) });
});

app.post('/api/ai/diagnose', async (req: Request, res: Response) => {
  const parsed = diagnoseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid diagnostic request', details: parsed.error.flatten() });
    return;
  }

  const satellite = engine.getSatellite(parsed.data.satelliteId);
  if (!satellite) {
    res.status(404).json({ error: `Unknown satellite: ${parsed.data.satelliteId}` });
    return;
  }

  const telemetryWindow =
    parsed.data.telemetryWindow && parsed.data.telemetryWindow.length > 0
      ? parsed.data.telemetryWindow
      : satellite.history.slice(-18);

  const relevantLogs =
    parsed.data.logs && parsed.data.logs.length > 0
      ? parsed.data.logs
      : engine.getLogs(40).filter((l) => l.satellite_id === satellite.id);

  try {
    const diagnostic = await generateFaultDiagnostic(satellite, telemetryWindow, relevantLogs);
    res.json({ telemetry_mode: 'SIMULATED', diagnostic });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI diagnostic generation failed';
    console.error('Gemini diagnostic error:', message);
    res.status(502).json({
      error: `AI diagnostic request failed: ${message}. Check GEMINI_API_KEY configuration in Settings > Secrets.`,
    });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SATGuard AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SATGuard AI server:', err);
  process.exit(1);
});

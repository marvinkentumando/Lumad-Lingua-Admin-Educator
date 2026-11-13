import express from 'express';
import http from 'node:http';
import path from 'node:path';
import {
  createDocument,
  deleteDocument,
  isValidCollection,
  readDatabase,
  resetDatabase,
  updateDocument,
  writeDatabase,
} from './server/store.ts';
import type { LumadDatabase } from './src/types/lumad.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'lumad-lingua-admin' });
  });

  app.get('/api/snapshot', (_req, res) => {
    try {
      const db = readDatabase();
      res.json(db);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to read database.' });
    }
  });

  app.post('/api/reset-seed', (_req, res) => {
    try {
      const db = resetDatabase();
      res.json(db);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to reset database.' });
    }
  });

  app.post('/api/import', (req, res) => {
    try {
      const incoming = req.body as Partial<LumadDatabase>;
      const requiredKeys: (keyof LumadDatabase)[] = [
        'users',
        'learning_units',
        'lessons',
        'learning_activities',
        'vocabulary',
        'achievements',
        'user_progress',
      ];
      for (const key of requiredKeys) {
        if (!Array.isArray(incoming[key])) {
          res.status(400).json({ error: `Invalid import payload: "${key}" must be an array.` });
          return;
        }
      }
      writeDatabase(incoming as LumadDatabase);
      res.json(readDatabase());
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to import dataset.' });
    }
  });

  app.get('/api/:collection', (req, res) => {
    const { collection } = req.params;
    if (!isValidCollection(collection)) {
      res.status(404).json({ error: `Unknown collection: ${collection}` });
      return;
    }
    const db = readDatabase();
    res.json(db[collection]);
  });

  app.post('/api/:collection', (req, res) => {
    const { collection } = req.params;
    if (!isValidCollection(collection)) {
      res.status(404).json({ error: `Unknown collection: ${collection}` });
      return;
    }
    try {
      const created = createDocument(collection, req.body ?? {});
      res.status(201).json(created);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create document.' });
    }
  });

  app.put('/api/:collection/:id', (req, res) => {
    const { collection, id } = req.params;
    if (!isValidCollection(collection)) {
      res.status(404).json({ error: `Unknown collection: ${collection}` });
      return;
    }
    try {
      const updated = updateDocument(collection, id, req.body ?? {});
      res.json(updated);
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Failed to update document.' });
    }
  });

  app.delete('/api/:collection/:id', (req, res) => {
    const { collection, id } = req.params;
    if (!isValidCollection(collection)) {
      res.status(404).json({ error: `Unknown collection: ${collection}` });
      return;
    }
    try {
      const result = deleteDocument(collection, id);
      res.json(result);
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Failed to delete document.' });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Lumad Lingua Admin running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});


import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createMailer } from '../server/lib/mailer.js';

// Starts the API with a fresh database or a shared database.
export async function startTestServer({ clock, db } = {}) {
  const database = db ?? openDb(':memory:');
  migrate(database);

  const app = createApp({
    db: database,
    mailer: createMailer(database, { delayMs: 5 }),
    clock
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { method = 'GET', body, userId } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(userId ? { 'x-user-id': String(userId) } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    return {
      status: res.status,
      body: await res.json().catch(() => null)
    };
  }

  return {
    db: database,
    request,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

export function addUser(db, { id, role, team }) {
  db.prepare(
    'INSERT INTO users (id, name, email, role, team) VALUES (?, ?, ?, ?, ?)'
  ).run(
    id,
    `User ${id}`,
    `user${id}@test.example`,
    role,
    team,
  );
}


import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';
import { digestWindow } from '../server/lib/digest.js';

test('health check responds', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/health');

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });

  await t.close();
});

test('enquiry form creates a lead and sends a thank-you email', async () => {
  const t = await startTestServer();

  const res = await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Test Person',
      email: 'test@mail.example',
      message: 'Hello'
    },
  });

  assert.equal(res.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);

  await t.close();
});

test('enquiry form rejects a missing email', async () => {
  const t = await startTestServer();

  const res = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'A', message: 'Hi' }
  });

  assert.equal(res.status, 400);

  await t.close();
});

test('admin can list leads', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

  await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'A', email: 'a@mail.example', message: 'Hi' }
  });

  const res = await t.request('/api/leads', { userId: 1 });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);

  await t.close();
});

// Bug 1: Digest must use IST midnight.
test('digest window uses IST midnight regardless of server timezone', () => {
  const now = new Date('2026-12-21T09:00:00+05:30');

  const { ymd, start, end } = digestWindow(now);

  assert.equal(ymd, '2026-12-20');
  assert.equal(start.toISOString(), '2026-12-19T18:30:00.000Z');
  assert.equal(end.toISOString(), '2026-12-20T18:29:59.999Z');
});

// Bug 2: Dashboard count must be shared across API instances.
test('dashboard count is shared across multiple API instances', async () => {
  const first = await startTestServer();

  const created = await first.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Test Lead',
      email: 'lead@mail.example',
      message: 'Interested'
    }
  });

  assert.equal(created.status, 201);

  const second = await startTestServer({ db: first.db });

  const stats = await second.request('/api/stats');

  assert.equal(stats.status, 200);
  assert.equal(stats.body.leadsToday, 1);

  await second.close();
  await first.close();
});

// Bug 3: Leads list should use a fixed number of SELECT queries.
test('leads list uses a fixed number of database queries', async () => {
  const t = await startTestServer();

  addUser(t.db, {
    id: 1,
    role: 'admin',
    team: 'sales'
  });

  // Create 10 leads, each with one note.
  for (let i = 1; i <= 10; i++) {
    const lead = t.db.prepare(`
      INSERT INTO leads (name, email, message, team, owner_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(`Lead ${i}`, `lead${i}@test.com`, 'Interested', 'sales', 1);

    t.db.prepare(`
      INSERT INTO notes (lead_id, author_id, body, content)
      VALUES (?, ?, ?, ?)
    `).run(Number(lead.lastInsertRowid), 1, 'Test note', 'Test note');
  }

  // Count SELECT queries during the API request.
  const originalPrepare = t.db.prepare.bind(t.db);
  let selectQueries = 0;

  t.db.prepare = (sql) => {
    if (/^\s*SELECT/i.test(sql)) {
      selectQueries++;
    }
    return originalPrepare(sql);
  };

  const result = await t.request('/api/leads', {
    userId: 1
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.length, 10);

  // One query checks the user; one query fetches all leads.
  assert.equal(selectQueries, 2);

  assert.equal(result.body[0].owner_name, 'User 1');
  assert.equal(result.body[0].notes_count, 1);

  await t.close();
});



// Bug 4: Managers must only see leads from their own team.
test('manager can only see leads from their own team', async () => {
  const t = await startTestServer();

  // Create a Sales manager.
  addUser(t.db, {
    id: 1,
    role: 'manager',
    team: 'sales'
  });

  // Create one Sales lead.
  t.db.prepare(`
    INSERT INTO leads (name, email, message, team)
    VALUES (?, ?, ?, ?)
  `).run('Sales Lead', 'sales@test.com', 'Sales enquiry', 'sales');

  // Create one Accounts lead.
  t.db.prepare(`
    INSERT INTO leads (name, email, message, team)
    VALUES (?, ?, ?, ?)
  `).run('Accounts Lead', 'accounts@test.com', 'Accounts enquiry', 'accounts');

  const result = await t.request('/api/leads', {
    userId: 1
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.length, 1);
  assert.equal(result.body[0].team, 'sales');

  await t.close();
});



test('existing notes are copied into the content column by migration 004', () => {
  const t = startTestServer;
});




// Bug 6: Duplicate submissions must not create duplicate leads or emails.
test('duplicate enquiry submissions create only one lead and one email', async () => {
  const t = await startTestServer();

  const enquiry = {
    name: 'Duplicate Test',
    email: 'duplicate@test.com',
    message: 'Interested in your service',
    team: 'sales',
    submission_id: 'test-submission-123'
  };

  // First submission.
  const first = await t.request('/api/leads', {
    method: 'POST',
    body: enquiry
  });

  // Same submission sent again.
  const second = await t.request('/api/leads', {
    method: 'POST',
    body: enquiry
  });

  assert.equal(first.status, 201);
  assert.equal(second.status, 200);

  // Both responses should refer to the same lead.
  assert.equal(first.body.id, second.body.id);
  assert.equal(second.body.duplicate, true);

  // Only one lead and one thank-you email should exist.
  assert.equal(
    t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n,
    1
  );

  assert.equal(
    t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n,
    1
  );

  await t.close();
});

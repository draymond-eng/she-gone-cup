// Local stand-in for GitHub Pages + Supabase: serves the files and runs the database functions as
// the public "anon" role. Usage: DATABASE_URL=postgresql://... node dev/server.js
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.pdf': 'application/pdf' };

export async function setup(url) {
  const c = new pg.Client(url);
  await c.connect();
  await c.query(`do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if; end $$`);
  // The parts of Supabase Storage that schema.sql relies on.
  await c.query(`create schema if not exists storage;
    create table if not exists storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table if not exists storage.objects (bucket_id text, name text, primary key (bucket_id, name));
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon; grant select, insert, delete on storage.objects to anon`);
  await c.query(await readFile(`${root}supabase/schema.sql`, 'utf8'));
  await c.query("select sgc.set_passcodes('golfers', 'chairman1')");
  await c.end();
}

export function serve(url, port) {
  const files = new Map();
  const pool = new pg.Pool({ connectionString: url });
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const object = path.match(/^\/storage\/v1\/object\/(public\/)?sgc-media\/([^/]+)$/);
    if (object) {
      const [, open, name] = object;
      if (open) {
        const f = files.get(name);
        return f ? res.writeHead(200, { 'content-type': f.type }).end(f.body) : res.writeHead(404).end();
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const c = await pool.connect();
      try {
        await c.query('begin; set local role anon');
        const { rowCount } = await c.query(req.method === 'DELETE' ? "delete from storage.objects where bucket_id = 'sgc-media' and name = $1" : "insert into storage.objects values ('sgc-media', $1)", [name]);
        await c.query('commit');
        if (req.method === 'DELETE' && rowCount) files.delete(name);
        if (req.method !== 'DELETE') files.set(name, { type: req.headers['content-type'], body: Buffer.concat(chunks) });
        return res.writeHead(rowCount ? 200 : 404).end('{}');
      } catch (err) { await c.query('rollback'); return res.writeHead(403).end(JSON.stringify({ message: err.message })); } finally { c.release(); }
    }
    const rpc = path.match(/^\/rest\/v1\/rpc\/(sgc_[a-z_]+)$/);
    try {
      if (rpc) {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const args = Object.entries(JSON.parse(raw || '{}'));
        if (args.some(([k]) => !/^[a-z_]+$/.test(k))) throw Error('bad argument');
        const c = await pool.connect();
        try {
          await c.query('begin; set local role anon');
          const { rows } = await c.query(`select public.${rpc[1]}(${args.map(([k], i) => `${k} => $${i + 1}`).join(', ')}) as out`,
            args.map(([, v]) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v)));
          await c.query('commit');
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(rows[0].out));
        } catch (err) { await c.query('rollback'); throw err; } finally { c.release(); }
        return;
      }
      const file = root + normalize(path === '/' ? '/index.html' : path).slice(1);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'text/plain', 'cache-control': 'no-cache' }).end(await readFile(file));
    } catch (err) {
      if (rpc) console.error(rpc[1], err.message);
      res.writeHead(rpc ? 400 : 404).end(JSON.stringify({ message: err.message }));
    }
  });
  server.on('close', () => pool.end());
  return new Promise((ok) => server.listen(port, () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await setup(process.env.DATABASE_URL);
  await serve(process.env.DATABASE_URL, Number(process.env.PORT ?? 3000));
  console.log(`http://localhost:${process.env.PORT ?? 3000}  (passcodes: golfers / chairman1)`);
}

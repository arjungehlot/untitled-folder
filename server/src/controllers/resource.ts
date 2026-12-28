import { Router, type Request, type Response } from 'express';
import type { Model } from 'mongoose';
import type { ZodType } from 'zod';
import { allow } from '../middleware/auth.js';
import { audit } from '../services/core.js';
import { can, txn } from '../utils/context.js';
import { addDays } from '../utils/date.js';
import { conflict, forbidden, notFound } from '../utils/errors.js';
import { cols, sendTable } from '../utils/export.js';

export interface Action { perm?: string; schema?: ZodType; run: (id: string, body: any) => Promise<any> }
export interface Resource {
  path: string; model: Model<any>; module: string; entity: string;
  schema?: ZodType; search?: string[]; populate?: (string | [string, string])[]; filters?: string[]; dateField?: string; sort?: string;
  /** Custom create inside a transaction. Defaults to inserting the validated body. */
  make?: (b: any) => Promise<any>;
  /** Turns the validated body into the fields to store on update. */
  revise?: (b: any, doc: any) => Promise<any> | any;
  editable?: string[]; removable?: string[]; refs?: [Model<any>, string][]; after?: (doc: any, before: any) => Promise<void>;
  actions?: Record<string, Action>; exportCols?: string; hide?: { fields: string[]; unless: string };
  /** 'read' disables create, update and delete. */
  mode?: 'read';
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const populate = (q: any, r: Resource) => { for (const p of r.populate ?? []) q = Array.isArray(p) ? q.populate(p[0], p[1]) : q.populate(p); return q; };
const clean = (d: any, r: Resource) => { if (r.hide && !can(r.hide.unless)) for (const f of r.hide.fields) delete d[f]; return d; };
const read = async (r: Resource, id: string) => { const d = await populate(r.model.findById(id), r).lean(); if (!d) throw notFound(); return clean(d, r); };

function listQuery(r: Resource, q: Record<string, any>) {
  const f: any = {};
  for (const k of r.filters ?? []) { const v = q[k]; if (typeof v === 'string' && v) f[k] = v === 'true' ? true : v === 'false' ? false : v.includes(',') ? { $in: v.split(',') } : v; }
  if (r.dateField && (q.from || q.to)) f[r.dateField] = { ...(q.from ? { $gte: new Date(String(q.from)) } : {}), ...(q.to ? { $lt: addDays(new Date(String(q.to)), 1) } : {}) };
  if (typeof q.q === 'string' && q.q.trim() && r.search?.length) { const rx = new RegExp(esc(q.q.trim().slice(0, 80)), 'i'); f.$or = r.search.map((s) => ({ [s]: rx })); }
  const s = String(q.sort || r.sort || '-createdAt'); const key = s.replace(/^-/, '');
  const sort: any = r.model.schema.path(key) ? { [key]: s.startsWith('-') ? -1 : 1, _id: -1 } : { createdAt: -1 };
  return { f, sort };
}

export function resourceRouter(r: Resource) {
  const x = Router(); const P = (a: string) => allow(`${r.module}:${a}`);
  /** Searching by a party's name needs the related collection, so it is resolved to ids first. */
  const withParty = async (req: Request, f: any) => {
    const q = String(req.query.q ?? '').trim(); if (!q || !f.$or) return;
    for (const p of r.populate ?? []) { const path = Array.isArray(p) ? p[0] : p; if (!['supplier', 'customer', 'employee', 'item', 'machine'].includes(path)) continue; const M = r.model.db.model((r.model.schema.path(path) as any).options.ref); const ids = await M.find({ name: new RegExp(esc(q), 'i') }).distinct('_id'); if (ids.length) f.$or.push({ [path]: { $in: ids } }); }
  };
  x.get('/', P('view'), async (req, res) => {
    const { f, sort } = listQuery(r, req.query); await withParty(req, f);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20)); const page = Math.max(1, Number(req.query.page) || 1);
    const [rows, total] = await Promise.all([populate(r.model.find(f), r).sort(sort).skip((page - 1) * limit).limit(limit).lean(), r.model.countDocuments(f)]);
    res.json({ rows: rows.map((d: any) => clean(d, r)), total, page, limit });
  });
  if (r.exportCols) x.get('/export', P('export'), async (req, res) => {
    const { f, sort } = listQuery(r, req.query); await withParty(req, f);
    const hidden = r.hide && !can(r.hide.unless) ? r.hide.fields : [];
    const rows = await populate(r.model.find(f), r).sort(sort).limit(20000).lean();
    await sendTable(res, String(req.query.format), r.path, cols(r.exportCols!).filter((c) => !hidden.includes(c.key)), rows);
  });
  x.get('/:id', P('view'), async (req, res) => { res.json(await read(r, req.params.id as string)); });
  if (r.mode !== 'read') {
    x.post('/', P('create'), async (req, res) => {
      const b = r.schema!.parse(req.body); guard(r, b);
      const d = await txn(async () => { if (r.make) return r.make(b); const [n] = await r.model.create([b]); await r.after?.(n, undefined); await audit('create', r.entity, n); return n; });
      res.status(201).json(await read(r, d._id));
    });
    x.put('/:id', P('edit'), async (req, res) => {
      const id = req.params.id as string; const b: any = r.schema!.parse(req.body); guard(r, b);
      await txn(async () => {
        const d = await r.model.findById(id); if (!d) throw notFound();
        if (r.editable && !r.editable.includes(d.status)) throw conflict(`This record is ${String(d.status).replaceAll('_', ' ')} and can no longer be edited`);
        if (typeof req.body.__v === 'number' && req.body.__v !== d.__v) throw conflict('Someone else changed this record. Reload it and try again.');
        const before = d.toObject(); d.set(r.revise ? await r.revise(b, d) : b); await d.save(); await r.after?.(d, before); await audit('update', r.entity, d, { before });
      });
      res.json(await read(r, id));
    });
    x.delete('/:id', P('delete'), async (req, res) => {
      await txn(async () => {
        const d = await r.model.findById(req.params.id); if (!d) throw notFound();
        if (r.removable && !r.removable.includes(d.status)) throw conflict(`This record is ${String(d.status).replaceAll('_', ' ')} and cannot be deleted. Cancel or reverse it instead.`);
        for (const [M, path] of r.refs ?? []) if (await M.exists({ [path]: d._id })) throw conflict('This record is used by other transactions. Mark it inactive instead.');
        await d.deleteOne(); await audit('delete', r.entity, d);
      });
      res.json({ ok: true });
    });
  }
  for (const [name, a] of Object.entries(r.actions ?? {})) x.post(`/:id/${name}`, allow(a.perm ?? `${r.module}:edit`), async (req: Request, res: Response) => {
    const body = a.schema ? a.schema.parse(req.body ?? {}) : {}; const id = req.params.id as string;
    const out = await txn(() => a.run(id, body)); const cur = await r.model.findById(id);
    res.json({ record: cur ? await read(r, id) : null, created: out && String(out._id) !== id ? { _id: out._id, no: out.no } : undefined });
  });
  return x;
}
function guard(r: Resource, b: any) { if (r.hide && !can(r.hide.unless)) for (const f of r.hide.fields) if (b[f]) throw forbidden(`You cannot set ${f}`); }

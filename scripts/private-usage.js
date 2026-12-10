import { cacheOperation } from '../src/cache.js';
import { aiOperation } from '../src/ai-allowance.js';
import { dailyNeuronCap } from '../public/lib/ai-budget.js';
// The private preview and older launchers share the same durable counters.
import { DatabaseSync } from 'node:sqlite';

export const privateCaps = Object.freeze({ month: 800, day: 120, window: 6, ai: 64, neurons: dailyNeuronCap });
const labels = {
  month: 'Private monthly Tavily credits', day: 'Private daily Tavily credits',
  window: 'Comparison starts per 10 minutes'
};

export class PrivateUsage {
  constructor(file, clock = Date.now, {snapshot,legacyAudit}={}) {
    this.file = file;
    this.clock = clock;
    this.aiSettings={callCap:privateCaps.ai,neuronCap:privateCaps.neurons,snapshot,legacyAudit};
  }

  recordReceipt(id,data) {
    const db=new DatabaseSync(this.file);
    try {
      db.exec('PRAGMA busy_timeout=4000');
      db.exec('CREATE TABLE IF NOT EXISTS research_receipts (id TEXT PRIMARY KEY, detail TEXT NOT NULL)');
      db.prepare('INSERT OR REPLACE INTO research_receipts VALUES(?,?)').run(id,JSON.stringify(data));
    } finally { db.close(); }
  }
  cache(msg) {
    const db = new DatabaseSync(this.file);
    try {
      db.exec('PRAGMA busy_timeout=4000');
      db.exec('BEGIN IMMEDIATE');
      const result = cacheOperation((query,...params) => {
        const statement = db.prepare(query);
        return query.startsWith('SELECT') ? statement.all(...params) : statement.run(...params);
      }, msg, this.clock());
      db.exec('COMMIT');
      return result;
    } finally { db.close(); }
  }

  ai(op,msg={}) {
    const db=new DatabaseSync(this.file);
    try{
      db.exec('PRAGMA busy_timeout=4000');
      db.exec('BEGIN IMMEDIATE');
      db.exec('CREATE TABLE IF NOT EXISTS usage (bucket TEXT PRIMARY KEY, n INTEGER NOT NULL, until_ms INTEGER NOT NULL)');
      const sql=(query,...args)=>query.startsWith('SELECT')?db.prepare(query).all(...args):db.prepare(query).run(...args);
      const result=aiOperation(sql,this.clock(),this.aiSettings,op,msg);
      db.exec('COMMIT');
      return result;
    }finally{db.close();}
  }

  // Check headroom and debit in a single write transaction across all preview processes.
  change(required = {}, debit = {}) {
    if(required.ai||debit.ai||required.aiNeurons||debit.aiNeurons)throw Error('Use the stage-specific AI allowance ledger.');
    const now = this.clock();
    const date = new Date(now);
    const day = date.toISOString().slice(0, 10);
    const dayEnd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
    const monthEnd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
    const window = Math.floor(now / 600000);
    const periods = {
      month: ['m' + day.slice(0, 7), monthEnd], day: ['d' + day, dayEnd],
      window: ['w' + window, (window + 1) * 600000]
    };
    const db = new DatabaseSync(this.file);
    try {
      db.exec('PRAGMA busy_timeout=4000');
      db.exec('BEGIN IMMEDIATE');
      db.exec('CREATE TABLE IF NOT EXISTS usage (bucket TEXT PRIMARY KEY, n INTEGER NOT NULL, until_ms INTEGER NOT NULL)');
      db.prepare("DELETE FROM usage WHERE until_ms <= ? AND bucket NOT LIKE 'ai%'").run(now);
      const read = db.prepare('SELECT n FROM usage WHERE bucket=?');
      const add = db.prepare('INSERT INTO usage VALUES (?,?,?) ON CONFLICT(bucket) DO UPDATE SET n=n+excluded.n');
      const allowance = {}, blocked = [], charged = [];
      for (const [name, [key, end]] of Object.entries(periods)) {
        const limit = privateCaps[name];
        const used = read.get(key)?.n ?? 0;
        const remaining = Math.max(0, limit - used);
        allowance[name] = { label: labels[name], limit, remaining, resetAt: new Date(end).toISOString() };
        if ((required[name] || 0) > remaining) blocked.push(name);
      }
      if (!blocked.length) {
        for (const [name, amount] of Object.entries(debit)) {
          const [key, end] = periods[name];
          add.run(key, amount, end);
          allowance[name].remaining -= amount;
          charged.push(key);
        }
      }
      const sql=(query,...args)=>query.startsWith('SELECT')?db.prepare(query).all(...args):db.prepare(query).run(...args);
      Object.assign(allowance,aiOperation(sql,now,this.aiSettings,'status').allowance);
      db.exec('COMMIT');
      return { allowance, blocked, charged };
    } finally {
      db.close(); // An unfinished transaction rolls back.
    }
  }

  // Only a confirmed rejection can undo this dispatch. Never touch a new period.
  refund(charged) {
    const db = new DatabaseSync(this.file);
    try {
      db.exec('PRAGMA busy_timeout=4000');
      db.exec('BEGIN IMMEDIATE');
      const undo = db.prepare('UPDATE usage SET n=n-1 WHERE bucket=? AND n>0');
      for (const key of charged) if(/^[mdw][0-9-]+$/.test(key))undo.run(key);
      db.exec('COMMIT');
    } finally {
      db.close();
    }
  }
}

export function limitMessage({ allowance, blocked }, required) {
  return blocked.map(name => {
    const item = allowance[name];
    return item.label + ' limit reached. ' + item.remaining + ' of ' + item.limit +
      ' left. This request needs ' + required[name] + '. Resets at ' + item.resetAt.replace('T', ' ').replace('.000Z', ' UTC') + '.';
  }).join(' ');
}

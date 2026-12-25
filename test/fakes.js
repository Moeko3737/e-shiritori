// テスト用の「にせ Cloudflare」。Durable Object の SQLite の動きを Node で真似する。

import { DatabaseSync } from "node:sqlite";

function bind(args) {
  return args.map((a) => (a instanceof ArrayBuffer ? new Uint8Array(a) : a));
}

export function fakeSql() {
  const db = new DatabaseSync(":memory:");
  return {
    exec(query, ...args) {
      const stmt = db.prepare(query);
      const isRead = /^\s*(SELECT|WITH|PRAGMA)/i.test(query);
      const rows = isRead ? stmt.all(...bind(args)).map((r) => ({ ...r })) : (stmt.run(...bind(args)), []);
      return {
        toArray: () => rows,
        one: () => {
          if (rows.length !== 1) throw new Error("expected one row");
          return rows[0];
        },
      };
    },
  };
}

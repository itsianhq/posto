// Seeds the local D1 database with a ready-to-use admin, mailboxes and one message,
// so the app can be exercised at http://localhost:3000 without running /setup.
// Usage: pnpm db:migrate:local && pnpm seed:local
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hashPassword } from "better-auth/crypto"

const email = "admin@local.test"
const password = "localtest123"
const now = Date.now()
const hash = await hashPassword(password)
const q = (s) => `'${String(s).replace(/'/g, "''")}'`

const sql = `
DELETE FROM settings; DELETE FROM mailbox_members; DELETE FROM mailboxes; DELETE FROM domains;
DELETE FROM account; DELETE FROM session; DELETE FROM user;
INSERT INTO settings(key,value) VALUES ('auth_secret','local-dev-secret-0123456789abcdef0123456789'),('team_name','Local Team'),('setup_completed_at','${new Date(now).toISOString()}'),('account_id','local'),('worker_name','posto');
INSERT INTO user(id,name,email,email_verified,role,created_at,updated_at) VALUES ('u1','Local Admin',${q(email)},1,'admin',${now},${now});
INSERT INTO account(id,account_id,provider_id,user_id,password,created_at,updated_at) VALUES ('a1','u1','credential','u1',${q(hash)},${now},${now});
INSERT INTO domains(id,name,zone_id,routing_status,sending_status) VALUES ('d1','bazzar.test','z1','ready','ready');
INSERT INTO mailboxes(id,domain_id,local_part,display_name,type) VALUES ('m1','d1','admin','Local Admin','personal'),('m2','d1','support','Support','shared');
INSERT INTO mailbox_members(mailbox_id,user_id,role,can_send) VALUES ('m1','u1','owner',1),('m2','u1','owner',1);
INSERT OR REPLACE INTO contacts(mailbox_id,email,name,use_count,last_used_at) VALUES ('m1','bob@example.com','Bob Example',3,${now});
INSERT OR REPLACE INTO threads(id,mailbox_id,subject,subject_norm,snippet,participants_json,folder,message_count,last_message_at) VALUES ('t1','m1','Hello','hello','Check','["ian@example.com","admin@bazzar.test"]','inbox',1,${now});
INSERT OR REPLACE INTO messages(id,thread_id,mailbox_id,direction,rfc_message_id,from_json,to_json,subject,snippet,html_body,text_body,received_at,auth_dmarc,created_at,updated_at) VALUES ('msg1','t1','m1','in','<x1@example.com>','{"name":"Ian","address":"ian@example.com"}','[{"name":"","address":"admin@bazzar.test"}]','Hello','Check','<div dir="ltr">Check</div>','Check',${now},'pass',${now},${now});
`
const file = join(mkdtempSync(join(tmpdir(), "posto-seed-")), "seed.sql")
writeFileSync(file, sql)
execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "DB", "--local", "--file", file], { stdio: "ignore" })
console.log(`Seeded local DB. Sign in as ${email} / ${password}`)
